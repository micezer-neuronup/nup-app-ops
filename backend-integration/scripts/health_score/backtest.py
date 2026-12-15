# ────── Health score backtest (read-only) ───────────────────────────────────────────────────────────────────────────────────────
# ── Which combination of signals predicts a lost customer, and with which weights? Nothing is written in the database.
# ── Moments: the same as server/db/audits/2026-12_health_score_checks.sql. Every paid period of a NeuronUP plan (Zoho invoices)
# ── that ended at least 60 days ago with 60 days of usage before the moment (30 days before the end, when CS would call).
# ── Lost = no later paid period. Lost moments whose centre started a Stripe subscription around the end are excluded: they moved
# ── from manual to Stripe, their Zoho invoices stop but they did not leave.
# ── Models (logistic regression, pure Python: requirements.txt has no numpy), compared by AUC out of sample:
# ──   - old health_score (daily_events.py formula, recomputed at the moment), as a baseline;
# ──   - usage: days with login (buckets), trend (falls / starts again), parts of the product used;
# ──   - profile: Product model V1 (retention/risk_model.py) with tenure at the moment and via = manual (they were invoiced in Zoho);
# ──   - usage + profile.
# ── The profile is the CURRENT snapshot (center_profile): centres lost before it started being collected have none. Profile models
# ── are compared only on the moments with a profile, next to usage on that same subset.
# ── Validation: 5 folds by centre (a centre is never in train and test at once: monthly centres repeat ~5 times) and a time split
# ── (train on periods ending before --split, test on the rest).
# ── At the end, "Modelo final": the weights of health_score/model.py (FEATURES), fitted on all the moments, ready to copy.
# ── Run (container): python3 -u scripts/health_score/backtest.py [--split 2026-06-01]
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import os
import sys
import math
import argparse
import psycopg2
import psycopg2.extras
from datetime import date
from pathlib import Path
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from health_score.model import usage_features, profile_logit, FEATURES as FINAL_FEATURES  # noqa: E402

env_path = Path(__file__).resolve().parent.parent.parent / ".env.development"
load_dotenv(dotenv_path=env_path)

FOLDS = 5
RIDGE = 1e-3
PERIODS = ('anual', 'mensual', 'todos')

MOMENTS_SQL = """
WITH credited AS (
  SELECT invoice_number, SUM(amount_eur) AS credited_eur
  FROM billing.credit_notes WHERE status NOT IN ('void', 'draft') AND hubspot_deleted_at IS NULL GROUP BY 1
),
valid AS (
  SELECT i.* FROM billing.invoices i LEFT JOIN credited c USING (invoice_number)
  WHERE i.hubspot_deleted_at IS NULL AND i.status NOT IN ('void', 'cancelled', 'draft') AND i.nup_center_id ~ '^[0-9]+$'
    AND NOT (c.credited_eur IS NOT NULL AND c.credited_eur >= i.amount_eur - 0.01)
),
refunded_lines AS (
  SELECT DISTINCT x.invoice_line_item_id FROM billing.credit_note_items x
  JOIN billing.credit_notes cn USING (credit_note_number)
  WHERE cn.status NOT IN ('void', 'draft') AND x.hubspot_deleted_at IS NULL AND x.invoice_line_item_id IS NOT NULL
),
periods AS (
  SELECT v.nup_center_id, a.service_end, MIN(a.service_start) AS service_start
  FROM valid v
  JOIN billing.invoice_items a ON a.invoice_number = v.invoice_number
  JOIN billing.products p USING (zoho_item_id)
  WHERE a.hubspot_deleted_at IS NULL AND a.product_kind = 'Recurrente' AND a.service_end IS NOT NULL
    AND p.family IN ('platform', 'legacy_licence')
    AND a.service_end <= v.invoice_date + INTERVAL '3 years'
    AND NOT EXISTS (SELECT 1 FROM refunded_lines r WHERE r.invoice_line_item_id = a.zoho_line_item_id)
  GROUP BY 1, 2
),
history AS (SELECT MIN(stat_date) AS first_day FROM analytics.daily_stats),
moments AS (
  SELECT p.nup_center_id, p.service_end, (p.service_end - 30) AS moment,
         CASE WHEN p.service_start IS NULL THEN 'otro'
              WHEN p.service_end - p.service_start >= 300 THEN 'anual'
              WHEN p.service_end - p.service_start <= 45 THEN 'mensual'
              ELSE 'otro' END AS period,
         NOT EXISTS (SELECT 1 FROM periods q WHERE q.nup_center_id = p.nup_center_id
                       AND q.service_end > p.service_end + 15) AS lost
  FROM periods p, history h
  WHERE p.service_end - 90 >= h.first_day AND p.service_end <= CURRENT_DATE - 60
)
SELECT m.nup_center_id, m.service_end, m.moment, m.period, m.lost,
       EXISTS (SELECT 1 FROM core.subscriptions s
               WHERE s.nup_center_id = m.nup_center_id AND s.source = 'stripe'
                 AND s.start_date::date BETWEEN m.service_end - 60 AND m.service_end + 60) AS to_stripe,
       COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date >= m.moment - 30) AS days_30,
       COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date < m.moment - 30) AS days_prev_30,
       COUNT(*) FILTER (WHERE d.total_logins > 0) AS days_60,
       COALESCE(SUM(d.activities_started + d.exercises_downloaded + d.materials_downloaded), 0) AS activities,
       COALESCE(SUM(d.sessions_started), 0) AS sessions,
       COALESCE(SUM(d.tests_started), 0) AS tests,
       COALESCE(SUM(d.reports_created), 0) AS reports,
       COALESCE(SUM(d.sessions_started) FILTER (WHERE d.stat_date >= m.moment - 30), 0) AS sessions_started_30,
       COALESCE(SUM(d.sessions_finished) FILTER (WHERE d.stat_date >= m.moment - 30), 0) AS sessions_finished_30,
       pr.country_code, pr.parent_id, pr.num_employees, pr.center_type, pr.first_subscription_created_at,
       (pr.center_id IS NOT NULL) AS has_profile
FROM moments m
LEFT JOIN analytics.daily_stats d
  ON d.center_id = m.nup_center_id AND d.stat_date >= m.moment - 60 AND d.stat_date < m.moment
LEFT JOIN analytics.center_profile pr ON pr.center_id = m.nup_center_id
GROUP BY m.nup_center_id, m.service_end, m.moment, m.period, m.lost,
         pr.center_id, pr.country_code, pr.parent_id, pr.num_employees, pr.center_type, pr.first_subscription_created_at
"""


def get_db_connection():
    return psycopg2.connect(
        host=os.getenv('DB_HOST'), database=os.getenv('DB_NAME'),
        user=os.getenv('DB_USER'), password=os.getenv('DB_PASSWORD'),
        port=os.getenv('DB_PORT')
    )


# ────── Features ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Usage: login-day buckets against "16 or more" (flat above 15 in the audit), trend flags against stable / up, breadth 0-4.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
USAGE_FEATURES = ['login_0', 'login_1_5', 'login_6_15', 'trend_falls', 'trend_starts', 'breadth']


def old_score(r):
    freq = min(50, r['days_30'] / 10 * 50)
    adopt = (min(50, (r['sessions_finished_30'] / r['sessions_started_30']) / 0.8 * 50)
             if r['sessions_started_30'] > 0 else 0)
    return round(freq + adopt)


def features(r):
    f = usage_features(r['days_60'], r['days_30'], r['days_prev_30'])
    f.update({
        'breadth': float((r['activities'] > 0) + (r['sessions'] > 0) + (r['tests'] > 0) + (r['reports'] > 0)),
        'old_score': float(old_score(r)),
        'profile_logit': None,
    })
    if r['has_profile']:
        profile = {
            'subscription_kind': 'backend',  # invoiced in Zoho at the moment: manual
            'country_code': r['country_code'], 'parent_id': r['parent_id'],
            'num_employees': r['num_employees'], 'center_type': r['center_type'],
            'first_subscription_created_at': r['first_subscription_created_at'],
        }
        f['profile_logit'] = profile_logit(profile, r['moment'])
    return f


# ────── Logistic regression (Newton / IRLS with a small ridge, intercept not penalised) ──────────────────────────────────────────
def solve(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        piv = max(range(c, n), key=lambda i: abs(m[i][c]))
        m[c], m[piv] = m[piv], m[c]
        if abs(m[c][c]) < 1e-12:
            raise ValueError('singular matrix')
        for i in range(c + 1, n):
            k = m[i][c] / m[c][c]
            for j in range(c, n + 1):
                m[i][j] -= k * m[c][j]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (m[i][n] - sum(m[i][j] * x[j] for j in range(i + 1, n))) / m[i][i]
    return x


def sigmoid(z):
    return 1 / (1 + math.exp(-z)) if z > -30 else 0.0


def fit(xs, ys):
    """xs: rows of features (without intercept). Returns [intercept, *coefficients]."""
    rows = [[1.0] + x for x in xs]
    k = len(rows[0])
    beta = [0.0] * k
    for _ in range(50):
        grad = [0.0] * k
        hess = [[0.0] * k for _ in range(k)]
        for x, y in zip(rows, ys):
            p = sigmoid(sum(b * v for b, v in zip(beta, x)))
            w = p * (1 - p)
            for i in range(k):
                grad[i] += (y - p) * x[i]
                for j in range(i, k):
                    hess[i][j] += w * x[i] * x[j]
        for i in range(k):
            for j in range(i):
                hess[i][j] = hess[j][i]
            if i > 0:
                grad[i] -= RIDGE * beta[i]
                hess[i][i] += RIDGE
        step = solve(hess, grad)
        beta = [b + s for b, s in zip(beta, step)]
        if max(abs(s) for s in step) < 1e-7:
            break
    return beta


def predict(beta, x):
    return sigmoid(beta[0] + sum(b * v for b, v in zip(beta[1:], x)))


def auc(scores, ys):
    """Probability that a lost moment scores above a kept one (ties count half)."""
    pairs = sorted(zip(scores, ys))
    pos = sum(ys)
    neg = len(ys) - pos
    if not pos or not neg:
        return None
    rank_sum, i = 0.0, 0
    while i < len(pairs):
        j = i
        while j < len(pairs) and pairs[j][0] == pairs[i][0]:
            j += 1
        avg_rank = (i + j + 1) / 2
        rank_sum += avg_rank * sum(y for _, y in pairs[i:j])
        i = j
    return (rank_sum - pos * (pos + 1) / 2) / (pos * neg)


# ────── Validation ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
def fold_of(center_id):
    return int(center_id) % FOLDS


def matrix(rows, cols):
    return [[r['f'][c] for c in cols] for r in rows]


def out_of_fold(rows, cols):
    preds = [None] * len(rows)
    for k in range(FOLDS):
        train = [r for r in rows if fold_of(r['nup_center_id']) != k]
        beta = fit(matrix(train, cols), [r['y'] for r in train])
        for i, r in enumerate(rows):
            if fold_of(r['nup_center_id']) == k:
                preds[i] = predict(beta, [r['f'][c] for c in cols])
    return preds


def time_split(rows, cols, split):
    train = [r for r in rows if r['service_end'] < split]
    test = [r for r in rows if r['service_end'] >= split]
    if len(train) < 50 or len(test) < 50 or not sum(r['y'] for r in test):
        return None, len(test)
    beta = fit(matrix(train, cols), [r['y'] for r in train])
    return auc([predict(beta, [r['f'][c] for c in cols]) for r in test], [r['y'] for r in test]), len(test)


def fmt(v):
    return '   —  ' if v is None else f'{v:6.3f}'


# ────── Report ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def report(label, rows, split):
    lost = sum(r['y'] for r in rows)
    print(f"\n══ {label}: {len(rows)} momentos, {lost} perdidos ({100 * lost / max(1, len(rows)):.1f} %), "
          f"{len({r['nup_center_id'] for r in rows})} centros")
    if lost < 30:
        print("   Menos de 30 perdidos: no concluyente, se omite.")
        return

    period_cols = ['period_annual'] if label == 'todos' else []
    usage = USAGE_FEATURES + period_cols
    ys = [r['y'] for r in rows]

    print("\n   AUC (0,5 = azar; 1 = perfecto). Validación cruzada por centro / partición temporal "
          f"(entrena antes de {split}, prueba después)")
    print(f"   {'modelo':<34}{'momentos':>9}{'CV':>8}{'temporal':>10}")

    def line(name, subset, cols=None, score=None):
        sy = [r['y'] for r in subset]
        if score:
            cv = auc([score(r) for r in subset], sy)
            ts = auc([score(r) for r in subset if r['service_end'] >= split],
                     [r['y'] for r in subset if r['service_end'] >= split])
        else:
            cv = auc(out_of_fold(subset, cols), sy)
            ts, _ = time_split(subset, cols, split)
        print(f"   {name:<34}{len(subset):>9}{fmt(cv):>8}{fmt(ts):>10}")

    line('health_score actual', rows, score=lambda r: -r['f']['old_score'])
    line('solo días con login', rows, score=lambda r: -r['days_60'])
    line('uso', rows, usage)

    with_profile = [r for r in rows if r['f']['profile_logit'] is not None]
    if sum(r['y'] for r in with_profile) >= 30:
        print(f"   — solo momentos con perfil ({len(with_profile)}):")
        line('uso (mismo subconjunto)', with_profile, usage)
        line('perfil (modelo V1, sin reajustar)', with_profile, score=lambda r: r['f']['profile_logit'])
        line('uso + perfil', with_profile, usage + ['profile_logit'])
    else:
        print("   Pocos momentos con perfil: no se comparan los modelos de perfil.")

    # ── Weights fitted on all the moments of the group (what the new score would use)
    beta = fit(matrix(rows, usage), ys)
    print("\n   Pesos del modelo de uso (ajustado con todos los momentos). OR = multiplica las probabilidades de perderse por")
    print(f"   {'variable':<16}{'coef':>8}{'OR':>8}")
    print(f"   {'(intercepto)':<16}{beta[0]:>8.3f}{'':>8}")
    for c, b in zip(usage, beta[1:]):
        print(f"   {c:<16}{b:>8.3f}{math.exp(b):>8.2f}")

    # ── Calibration: out-of-fold predicted risk by decile vs the real % lost
    preds = out_of_fold(rows, usage)
    order = sorted(range(len(rows)), key=lambda i: preds[i])
    print("\n   Calibración (validación cruzada): deciles de riesgo previsto, de menor a mayor")
    print(f"   {'decil':<7}{'momentos':>9}{'previsto %':>12}{'real %':>9}")
    n = len(order)
    for d in range(10):
        idx = order[d * n // 10:(d + 1) * n // 10]
        if not idx:
            continue
        pred = 100 * sum(preds[i] for i in idx) / len(idx)
        real = 100 * sum(ys[i] for i in idx) / len(idx)
        print(f"   {d + 1:<7}{len(idx):>9}{pred:>12.1f}{real:>9.1f}")


# ────── Final model: the weights health_score/model.py uses (copy the printed block into its COEFFICIENTS) ─────────────────────
def final_model(rows):
    groups = {
        'anual': [r for r in rows if r['period'] == 'anual' and r['f']['profile_logit'] is not None],
        'anual_sin_perfil': [r for r in rows if r['period'] == 'anual'],
        'mensual': [r for r in rows if r['period'] == 'mensual'],
    }
    print("\n══ Modelo final (health_score/model.py)")
    print(f"   {'modelo':<18}{'momentos':>9}{'perdidos':>9}{'AUC CV':>8}")
    coefficients = {}
    for name, subset in groups.items():
        cols = FINAL_FEATURES[name]
        cv = auc(out_of_fold(subset, cols), [r['y'] for r in subset])
        print(f"   {name:<18}{len(subset):>9}{sum(r['y'] for r in subset):>9}{fmt(cv):>8}")
        beta = fit(matrix(subset, cols), [r['y'] for r in subset])
        coefficients[name] = dict(zip(['intercept'] + cols, [round(b, 4) for b in beta]))
    print("\n   Copiar en health_score/model.py:")
    print("COEFFICIENTS = {")
    for name, c in coefficients.items():
        print(f"    '{name}': {{")
        for k, v in c.items():
            print(f"        '{k}': {v},")
        print("    },")
    print("}")


def main():
    ap = argparse.ArgumentParser(description='Backtest del health score (solo lectura)')
    ap.add_argument('--split', default='2026-06-01', help='fecha de fin de periodo para la partición temporal')
    args = ap.parse_args()
    split = date.fromisoformat(args.split)

    conn = get_db_connection()
    try:
        with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(MOMENTS_SQL)
            raw = cur.fetchall()
    finally:
        conn.close()

    migrated = [r for r in raw if r['lost'] and r['to_stripe']]
    rows = []
    for r in raw:
        if r['lost'] and r['to_stripe']:
            continue
        r = dict(r)
        r['y'] = 1 if r['lost'] else 0
        r['f'] = features(r)
        r['f']['period_annual'] = 1.0 if r['period'] == 'anual' else 0.0
        rows.append(r)

    print(f"Momentos: {len(raw)}. Excluidos por pasar a Stripe (perdidos en Zoho con suscripción de Stripe al final): "
          f"{len(migrated)}. Con perfil: {sum(1 for r in rows if r['has_profile'])}.")

    for period in PERIODS:
        subset = rows if period == 'todos' else [r for r in rows if r['period'] == period]
        report(period, subset, split)

    final_model(rows)


if __name__ == '__main__':
    main()
