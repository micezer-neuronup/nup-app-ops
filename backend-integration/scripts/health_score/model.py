# ────── Health score (model of 2026-12, see HEALTH_SCORE.md) ────────────────────────────────────────────────────────────────────
# ── Risk of losing a paying centre at its next renewal, from usage (daily_stats, 60 days) and, for annual / manual centres, the
# ── profile risk of Product (retention/risk_model.py). Logistic regression fitted by scripts/health_score/backtest.py on the
# ── invoiced periods of Zoho with a known outcome. The score is the PERCENTILE inside its type (annual / monthly):
# ── score = % of the centres of its type with a higher risk: 0 = the riskiest (and all tied with them), close to 100 = the
# ── healthiest. It ranks centres, it is not a probability.
# ── Types: annual = Stripe annual or manual whose last platform period is longer than 45 days; monthly = Stripe monthly or
# ── manual with periods of 45 days or less (Stripe monthly uses the monthly weights: the backtest only had manual monthly).
# ── Universe: centres with a live paid subscription (active / past_due). Trials get no score (the field is emptied).
# ── Reasons (reasons_of) go to the company property health_score_reasons (server/scripts/hubspotHealthScoreProperties.js).
# ── If the backtest is rerun and the weights change, copy its "Modelo final" block into COEFFICIENTS and update HEALTH_SCORE.md.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'opportunities'))
from retention.risk_model import profile_risk  # noqa: E402

MODEL_VERSION = '2026-12-15'
MONTHLY_MAX_DAYS = 45
WINDOW_DAYS = 60

# ── Features of each model. anual_sin_perfil: annual centres without a row in center_profile.
FEATURES = {
    'anual': ['login_0', 'login_1_5', 'login_6_15', 'trend_falls', 'trend_starts', 'profile_logit'],
    'anual_sin_perfil': ['login_0', 'login_1_5', 'login_6_15', 'trend_falls', 'trend_starts'],
    'mensual': ['login_0', 'login_1_5', 'login_6_15', 'trend_falls', 'trend_starts'],
}

# ── From the "Modelo final" block of backtest.py, run in prod on 2026-12-15 (AUC CV: anual 0.702, anual_sin_perfil 0.622,
# ── mensual 0.692). If set to None, the job refuses to score (and sends nothing).
COEFFICIENTS = {
    'anual': {
        'intercept': -0.0447,
        'login_0': 1.127,
        'login_1_5': 0.339,
        'login_6_15': -0.416,
        'trend_falls': 0.3799,
        'trend_starts': 1.1051,
        'profile_logit': 0.7983,
    },
    'anual_sin_perfil': {
        'intercept': -1.3441,
        'login_0': 1.0535,
        'login_1_5': 1.1118,
        'login_6_15': 0.1323,
        'trend_falls': 0.3919,
        'trend_starts': 0.9,
    },
    'mensual': {
        'intercept': -3.7252,
        'login_0': 1.8094,
        'login_1_5': 1.7228,
        'login_6_15': 1.1174,
        'trend_falls': 0.3424,
        'trend_starts': -1.0503,
    },
}


# ────── Features (shared with backtest.py) ──────────────────────────────────────────────────────────────────────────────────────
def usage_features(days_60, days_30, days_prev_30):
    """Login days in 60 days by bucket (reference: 16 or more) and trend of the last 30 days against the previous 30."""
    return {
        'login_0': 1.0 if days_60 == 0 else 0.0,
        'login_1_5': 1.0 if 1 <= days_60 <= 5 else 0.0,
        'login_6_15': 1.0 if 6 <= days_60 <= 15 else 0.0,
        'trend_falls': 1.0 if days_prev_30 > 0 and days_30 <= days_prev_30 * 0.5 else 0.0,
        'trend_starts': 1.0 if days_prev_30 == 0 and days_30 > 0 else 0.0,
    }


def profile_logit(profile, today):
    p = profile_risk(profile, today=today)['prob']
    return math.log(p / (1 - p))


def risk(model, f):
    c = COEFFICIENTS[model]
    z = c['intercept'] + sum(c[k] * f[k] for k in FEATURES[model])
    return 1 / (1 + math.exp(-z))


def percentile_scores(risks):
    """{center: risk} -> {center: 0-100} = % of its group with a HIGHER risk. The riskiest (and everyone tied with them, e.g.
    no login in 60 days) get 0; a healthy centre gets close to 100. Ties share the score."""
    values = sorted(risks.values())
    n = len(values)
    return {k: round(100 * (n - _upper(values, r)) / n) for k, r in risks.items()}


def _upper(values, x):
    lo, hi = 0, len(values)
    while lo < hi:
        mid = (lo + hi) // 2
        if values[mid] <= x:
            lo = mid + 1
        else:
            hi = mid
    return lo


# ────── Daily scoring ───────────────────────────────────────────────────────────────────────────────────────────────────────────
CENTRES_SQL = """
WITH live AS (
  SELECT s.nup_center_id AS center_id,
         bool_or(s.current_state IN ('active', 'past_due')) AS paid,
         bool_or(s.source = 'stripe' AND i.billing_interval = 'year') AS stripe_year,
         bool_or(s.source = 'stripe' AND i.billing_interval = 'month') AS stripe_month,
         bool_or(s.source = 'backend') AS manual
  FROM core.subscriptions s
  LEFT JOIN core.subscription_items i USING (subscription_id)
  WHERE s.current_state IN ('active', 'past_due', 'trial') AND s.nup_center_id ~ '^[0-9]+$'
  GROUP BY 1
),
first_start AS (
  SELECT nup_center_id AS center_id, MIN(start_date)::date AS first_start
  FROM core.subscriptions WHERE nup_center_id ~ '^[0-9]+$' GROUP BY 1
),
last_period AS (
  SELECT DISTINCT ON (v.nup_center_id) v.nup_center_id AS center_id, a.service_end - a.service_start AS days
  FROM billing.invoices v
  JOIN billing.invoice_items a ON a.invoice_number = v.invoice_number
  JOIN billing.products p USING (zoho_item_id)
  WHERE v.hubspot_deleted_at IS NULL AND v.status NOT IN ('void', 'cancelled', 'draft')
    AND a.hubspot_deleted_at IS NULL AND a.product_kind = 'Recurrente'
    AND a.service_start IS NOT NULL AND a.service_end IS NOT NULL
    AND p.family IN ('platform', 'legacy_licence')
  ORDER BY v.nup_center_id, a.service_end DESC
),
usage AS (
  SELECT center_id,
         COUNT(*) FILTER (WHERE total_logins > 0) AS days_60,
         COUNT(*) FILTER (WHERE total_logins > 0 AND stat_date > %(ref)s::date - 30) AS days_30,
         COUNT(*) FILTER (WHERE total_logins > 0 AND stat_date <= %(ref)s::date - 30) AS days_prev_30
  FROM analytics.daily_stats
  WHERE stat_date > %(ref)s::date - 60 AND stat_date <= %(ref)s::date
  GROUP BY 1
)
SELECT l.center_id, l.paid, l.stripe_year, l.stripe_month, l.manual, lp.days AS last_period_days, fs.first_start,
       COALESCE(u.days_60, 0) AS days_60, COALESCE(u.days_30, 0) AS days_30, COALESCE(u.days_prev_30, 0) AS days_prev_30,
       pr.center_id IS NOT NULL AS has_profile, pr.subscription_kind, pr.subscription_interval, pr.country_code,
       pr.parent_id, pr.num_employees, pr.center_type, pr.first_subscription_created_at
FROM live l
LEFT JOIN last_period lp USING (center_id)
LEFT JOIN first_start fs USING (center_id)
LEFT JOIN usage u USING (center_id)
LEFT JOIN analytics.center_profile pr ON pr.center_id = l.center_id
"""


def type_of(row):
    """anual / mensual. Annual wins when a centre has both."""
    if row['stripe_year']:
        return 'anual'
    if row['manual']:
        days = row['last_period_days']
        if days is None or days > MONTHLY_MAX_DAYS:
            return 'anual'
        return 'mensual'
    return 'mensual' if row['stripe_month'] else 'anual'


# ────── Reasons (HubSpot health_score_reasons) ──────────────────────────────────────────────────────────────────────────────────
# ── Only the signals that RAISE the risk in the centre's model (coefficient > 0), in this order: usage, trend, profile.
# ── The profile is a reason only in band medio / alto, with the factors of risk_model.py.
NO_REASONS = "Sin señales de riesgo"


def _days(n):
    return f"{n} {'día' if n == 1 else 'días'}"


def reasons_of(model, row, f, profile=None):
    c = COEFFICIENTS[model]
    out = []
    days_60, days_30, prev = row['days_60'], row['days_30'], row['days_prev_30']
    if f['login_0'] and c['login_0'] > 0:
        out.append("Sin conexión en 60 días")
    elif f['login_1_5'] and c['login_1_5'] > 0:
        out.append(f"Solo {_days(days_60)} con conexión en 60 días")
    elif f['login_6_15'] and c['login_6_15'] > 0:
        out.append(f"{_days(days_60)} con conexión en 60 días")
    if f['trend_falls'] and c['trend_falls'] > 0:
        out.append(f"Uso a la mitad o menos ({_days(days_30)} con conexión en 30 días, {prev} en los 30 anteriores)")
    if f['trend_starts'] and c['trend_starts'] > 0:
        out.append("Vuelve a entrar tras un mes sin conexión")
    if profile and profile['band'] in ('medio', 'alto') and c.get('profile_logit', 0) > 0:
        factors = ", ".join(x for x in (profile['factor1'], profile['factor2']) if x)
        out.append(f"Perfil de riesgo {profile['band']}: {factors}")
    return " · ".join(out) or NO_REASONS


def is_new_customer(row, ref_date):
    starts = [d.date() if hasattr(d, 'date') else d
              for d in (row.get('first_start'), row.get('first_subscription_created_at')) if d]
    return bool(starts) and (ref_date - min(starts)).days < WINDOW_DAYS


def compute_health_scores(cursor, ref_date):
    """{center_id: {'score': 0-100, 'reasons': text}} ({'score': None, 'reasons': None} for trials), and a summary per type.
    cursor must return dict rows."""
    if COEFFICIENTS is None:
        raise RuntimeError('health_score/model.py: COEFFICIENTS vacío; ejecuta backtest.py y copia el bloque "Modelo final"')
    cursor.execute(CENTRES_SQL, {'ref': ref_date})
    risks = {'anual': {}, 'mensual': {}}
    reasons = {}
    trials = []
    for row in cursor.fetchall():
        if not row['paid']:
            trials.append(row['center_id'])
            continue
        kind = type_of(row)
        f = usage_features(row['days_60'], row['days_30'], row['days_prev_30'])
        # ── A new customer (first subscription less than 60 days ago) has no "month without login" before: it did not exist yet.
        # ── In the backtest the moments are renewals, so "starts again" never meant onboarding: it does not count for them.
        if is_new_customer(row, ref_date):
            f['trend_starts'] = 0.0
        model = kind
        profile = None
        if kind == 'anual':
            if row['has_profile']:
                profile = profile_risk(dict(row), today=ref_date)
                f['profile_logit'] = math.log(profile['prob'] / (1 - profile['prob']))
            else:
                model = 'anual_sin_perfil'
        risks[kind][row['center_id']] = risk(model, f)
        reasons[row['center_id']] = reasons_of(model, row, f, profile)

    result = {c: {'score': None, 'reasons': None} for c in trials}
    for kind in risks:
        for c, score in percentile_scores(risks[kind]).items():
            result[c] = {'score': score, 'reasons': reasons[c]}
    summary = {kind: len(v) for kind, v in risks.items()}
    summary['trial'] = len(trials)
    return result, summary
