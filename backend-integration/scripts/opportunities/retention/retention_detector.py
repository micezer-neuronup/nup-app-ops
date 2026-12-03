# ────── Documented ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Weekly detection of the Retention opportunities (product 'retention' in commercial_opportunity).
# ── Who (profile risk of Product, retention/risk_model.py), when (end of the paid plan, invoices) and what to do (usage):
# ── the kinds and their thresholds are in retention/pool.py. AI brief only for renewal (retention/brief.py), after the
# ── main commit, like Assessment and Sessions; adoption has a fixed guide in the dashboard.
# ── Same lifecycle as Sessions: open ones are refreshed (their kind can change), pending ones that are no longer eligible
# ── expire, completed ones inside COOLDOWN_DAYS are refreshed but never expire, and the rest of the eligible centres are new.
# ── Run: retention_detector.py [--dry-run [--calibrate] [--brief]]
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import os
import sys
import json
import psycopg2
from datetime import datetime
from pathlib import Path
from dotenv import load_dotenv

# ── The shared code lives in scripts/opportunities/shared: we add scripts/opportunities to the path to import it.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from shared.scoring import WINDOW_DAYS, COOLDOWN_DAYS
import retention.pool as pool
from retention.pool import build_pool, fetch_centres, thresholds
from shared.plans import load_db_center_plans, fetch_plan_usage, offer_for, plan_details
from shared.ai_brief import write_briefs, fetch_context, brief_enabled
from retention.brief import generate_brief, signature, has_brief

# ────── Env configuration ───────────────────────────────────────────────────────────────────────────────────────────────────────
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
env_path = Path(__file__).resolve().parent.parent.parent.parent / ".env.development"
load_dotenv(dotenv_path=env_path)


# ────── Script configuration ────────────────────────────────────────────────────────────────────────────────────────────────────
# ── PRODUCT: value of commercial_opportunity.product for this module. DRY_RUN_TOP: candidates printed per kind with --dry-run.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
PRODUCT = 'retention'
DRY_RUN_TOP = 15
DRY_RUN_BRIEFS = 5
KIND_ORDER = ("renewal", "adoption")


def log(msg, level="INFO"):
    print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] [{level}] {msg}", flush=True)


def get_db_connection():
    return psycopg2.connect(
        host=os.getenv('DB_HOST'), database=os.getenv('DB_NAME'),
        user=os.getenv('DB_USER'), password=os.getenv('DB_PASSWORD'),
        port=os.getenv('DB_PORT')
    )


# ────── Calibration ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── --dry-run --calibrate: counts per kind (and high priority) with other values of each threshold, on the same data.
# ── One group changes at a time, the rest keep the values of retention/pool.py (marked with *).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
CALIBRATION = [
    ("Ventana de renovación (días por delante, vencida)", ("RENEWAL_AHEAD_DAYS", "RENEWAL_OVERDUE_DAYS"),
     [(60, 30), (90, 30), (90, 60), (120, 30)]),
    ("Uso débil (días sin conectarse, hasta % del mes anterior)", ("WEAK_NO_LOGIN_DAYS", "WEAK_DROP"),
     [(14, 0.5), (30, 0.5), (30, 0.3), (45, 0.5), (60, 0.3)]),
    ("Medio con equipo (profesionales mínimos)", ("MEDIUM_MIN_EMPLOYEES",), [(2,), (3,), (5,), (99,)]),
    ("Adopción (días, actividades mín., sesiones máx.)", ("ADOPTION_MIN_DAYS", "ADOPTION_MIN_ACTIVITIES", "ADOPTION_MAX_SESSIONS"),
     [(5, 20, 5), (8, 30, 5), (8, 30, 10), (8, 50, 5), (12, 50, 0), (12, 100, 5)]),
]


def count_by_kind(scored):
    counts = {k: [0, 0] for k in KIND_ORDER}
    for r in scored.values():
        if r["eligible"]:
            counts[r["kind"]][0] += 1
            counts[r["kind"]][1] += r["priority"] == 'alta'
    return counts


def run_calibration(centres):
    log("Calibración (Renovación / Adopción = total; entre paréntesis, prioridad alta):")
    for title, names, options in CALIBRATION:
        current = tuple(getattr(pool, n) for n in names)
        log(f"  {title}:")
        for values in options:
            for n, v in zip(names, values):
                setattr(pool, n, v)
            c = count_by_kind(build_pool(centres)[0])
            mark = "*" if values == current else " "
            log(f"   {mark} {', '.join(str(v) for v in values):>12} → {c['renewal'][0]:4} ({c['renewal'][1]:3}) / "
                f"{c['adoption'][0]:4} ({c['adoption'][1]:3}) = {c['renewal'][0] + c['adoption'][0]}")
        for n, v in zip(names, current):
            setattr(pool, n, v)


# ────── Justification and trigger details ───────────────────────────────────────────────────────────────────────────────────────
# ── trigger_details is what the dashboard reads (columns and modal of dashboard/.../retention/config.ts).
# ── The commercial_opportunity columns *_tests_60d hold the activities started in the window (the module has no single metric):
# ── total = activities, active days = days with logins, avg = activities per active day (capped by the column type).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
ACTION = {
    'renewal': "Llamar antes de la renovación: qué usa, qué le falta y si necesita formación.",
    'adoption': "Ofrecer formación en sesiones: ya trabaja con las actividades, falta llevarlas a sesiones con sus pacientes.",
}


def usage_cols(r):
    avg = round(r["activities"] / r["active_days"], 2) if r["active_days"] else 0.0
    return r["activities"], r["active_days"], min(avg, 999.99)


def build_justification(r):
    offer = f" Ofrecer {r['offer']}." if r["offer"] else ""
    return f"{r['track_reason']}. {ACTION[r['kind']]}{offer}"


# ────── Plan and offer ──────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Every centre gets its plan from our database (shared/plans.py load_db_center_plans: this job doesn't call the Ops API).
# ── Only renewal gets an offer: a legacy plan has to move to a new one when it renews, and a new plan whose team or usage
# ── doesn't fit it gets the one that does. Adoption is training, not a sale.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def attach_plans(cursor, scored):
    plans = load_db_center_plans(cursor, list(scored.keys()))
    renewal = [cid for cid, r in scored.items() if r["kind"] == 'renewal']
    plan_usage = fetch_plan_usage(cursor, renewal)
    for cid, r in scored.items():
        r["plan"] = plans[cid]
        r["offer"], r["offer_reasons"] = None, []
        if cid in renewal:
            r["offer"], r["offer_reasons"] = offer_for(r["plan"], r["employees"], plan_usage.get(cid))


def iso(d):
    return d.isoformat() if d else None


def build_trigger_details(r):
    risk = r["risk"] or {}
    return {
        "risk_prob": round(risk["prob"] * 100, 1) if risk else None,
        "risk_band": r["band"],
        "risk_factor1": risk.get("factor1"),
        "risk_factor2": risk.get("factor2"),
        "months_as_customer": risk.get("months"),
        "via": risk.get("via") or ('manual' if r["manual"] else 'stripe_annual'),
        "market": risk.get("market"),
        "renewal_date": iso(r["renewal_date"]),
        "days_to_renewal": r["days_to_renewal"],
        "renewal_source": r["renewal_source"],
        "billing_status": r.get("billing_status"),
        "pending_payment": r.get("pending_payment"),
        "invoiced_12m": r["invoiced_12m"],
        "last_invoice_date": iso(r.get("last_invoice_date")),
        "expected_loss": r.get("expected_loss"),
        "invoiced_estimated": r.get("invoiced_estimated"),
        "live_subscription": r["live"],
        "days_since_login": r["days_since_login"],
        "weak_usage": r["weak"],
        "active_days": r["active_days"],
        "days_recent": r["days_recent"],
        "days_previous": r["days_previous"],
        "activities_started": r["activities"],
        "downloads": r["downloads"],
        "sessions_started": r["sessions_started"],
        "sessions_finished": r["sessions_finished"],
        "reports_created": r["reports"],
        "therapists_max": r["therapists_max"],
        "num_employees": r["employees"],
        "num_patients": r.get("num_patients"),
        "country_code": r.get("country_code"),
        "segment": r["segment_name"],
        "segment_source": r["segment_source"],
        "priority": r["priority"],
        "track_reason": r["track_reason"],
        "check_reasons": r["check_reasons"],
        **plan_details(r["plan"], r["offer"], r["offer_reasons"]),
        **thresholds(),
    }


# ────── Retention detection ─────────────────────────────────────────────────────────────────────────────────────────────────────
# ── fetch_centres gets the universe with invoices, profile and usage (retention/pool.py); build_pool gives each centre its kind.
# ── With --dry-run we only print the counts and the top candidates of each kind, nothing is written.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def run_retention_detection(dry_run=False, calibrate=False, dry_run_brief=False):
    log(f"=== INICIANDO DETECCIÓN SEMANAL DE RETENCIÓN ({WINDOW_DAYS} días){' [DRY RUN]' if dry_run else ''} ===")
    conn = get_db_connection()
    cursor = conn.cursor()

    try:
        centres = fetch_centres(cursor)
        scored, controls = build_pool(centres)
        attach_plans(cursor, scored)
        eligible = sorted((cid for cid, r in scored.items() if r["eligible"]),
                          key=lambda cid: (scored[cid]["priority"] != 'alta', -scored[cid]["score"]))
        without_profile = sum(1 for r in centres.values() if not r["has_profile"])
        bands = {}
        for r in scored.values():
            bands[r["band"]] = bands.get(r["band"], 0) + 1
        c = count_by_kind(scored)

        log(f"Universo (manuales + Stripe anual): {len(centres)} | sin perfil de Amplitude: {without_profile} | "
            f"grupo de control (fuera): {controls}")
        log(f"Bandas de riesgo: {bands}")
        log(f"Renovación: {c['renewal'][0]} (alta {c['renewal'][1]}) | Adopción: {c['adoption'][0]} (alta {c['adoption'][1]})")
        log(f"Umbrales: {thresholds()}")

        if dry_run and calibrate:
            run_calibration(centres)

        if dry_run:
            for kind in KIND_ORDER:
                top = [cid for cid in eligible if scored[cid]["kind"] == kind][:DRY_RUN_TOP]
                log(f"Top {len(top)} {kind}:")
                for cid in top:
                    r = scored[cid]
                    prob = f"{round(r['risk']['prob'] * 100)}%" if r["risk"] else "sin perfil"
                    log(f"  centro {cid}: score {r['score']} ({r['priority']}) | riesgo {prob} {r['band'] or ''} | "
                        f"renueva {r['renewal_date']} ({r['renewal_source']}) | facturado 12m {r['invoiced_12m']:.0f} € | "
                        f"profesionales {r['employees']} | {r['segment_name']} | {r['track_reason']} | "
                        f"plan {r['plan']['label']} | oferta {r['offer'] or '-'}")
            if dry_run_brief:
                if not brief_enabled():
                    log("Briefs IA: sin OPENROUTER_API_KEY", "WARN")
                    return
                top = [cid for cid in eligible if has_brief(scored[cid])][:DRY_RUN_BRIEFS]
                context = fetch_context(cursor, top)
                log(f"Briefs IA de los top {len(top)} de renovación (no se guardan):")
                for cid in top:
                    brief = generate_brief(cid, scored[cid], context.get(cid))
                    log(f"  centro {cid} [{signature(scored[cid])}]: {json.dumps(brief, ensure_ascii=False)}")
            return

        cursor.execute("""
            SELECT id, center_id, status, opportunity_kind, ai_brief IS NOT NULL, ai_brief_signature
            FROM commercial_opportunity
            WHERE product = %s
              AND (status = 'pending'
                   OR (status = 'completed' AND COALESCE(updated_at, created_at) >= NOW() - %s * INTERVAL '1 day'))
        """, (PRODUCT, COOLDOWN_DAYS))
        open_rows = cursor.fetchall()
        blocked_centers = {str(row[1]) for row in open_rows}

        pending_briefs = []
        refreshed = expired = 0
        for opp_id, center_id, status, kind, brief_saved, brief_signature in open_rows:
            cid = str(center_id)
            r = scored.get(cid)
            if r and r["eligible"]:
                total, days, avg = usage_cols(r)
                cursor.execute("""
                    UPDATE commercial_opportunity
                    SET current_total_tests_60d = %s,
                        current_active_days_60d = %s,
                        current_avg_daily_60d = %s,
                        score = %s,
                        opportunity_kind = %s,
                        ai_justification = %s,
                        trigger_details = COALESCE(trigger_details, '{}'::jsonb) || %s::jsonb,
                        last_detected_at = NOW()
                    WHERE id = %s
                """, (total, days, avg, r["score"], r["kind"], build_justification(r),
                      json.dumps(build_trigger_details(r)), opp_id))
                refreshed += 1
                if kind != r["kind"]:
                    log(f"Centro {cid}: oportunidad {opp_id} cambia de {kind} a {r['kind']}")
                if has_brief(r):
                    if not brief_saved or brief_signature != signature(r):
                        pending_briefs.append((opp_id, cid, r))
                elif brief_saved:
                    # ── It moved to a kind without AI brief: the old one no longer applies
                    cursor.execute("UPDATE commercial_opportunity SET ai_brief = NULL, ai_brief_at = NULL, "
                                   "ai_brief_signature = NULL WHERE id = %s", (opp_id,))
            elif status == 'pending':
                total, days, avg = usage_cols(r) if r else (0, 0, 0)
                cursor.execute("""
                    UPDATE commercial_opportunity
                    SET status = 'expired',
                        current_total_tests_60d = %s,
                        current_active_days_60d = %s,
                        current_avg_daily_60d = %s,
                        updated_at = NOW()
                    WHERE id = %s
                """, (total, days, avg, opp_id))
                why = "ya no cumple ningún caso" if r else "fuera del universo o en el grupo de control"
                log(f"Centro {cid}: oportunidad {opp_id} ({kind}) → 'expired' ({why})")
                expired += 1

        new_opportunities = 0
        for cid in eligible:
            if cid in blocked_centers:
                continue
            r = scored[cid]
            total, days, avg = usage_cols(r)
            cursor.execute("""
                INSERT INTO commercial_opportunity
                    (center_id, product, status, created_at, last_detected_at, total_tests_60d, active_days_60d,
                     avg_daily_60d, current_total_tests_60d, current_active_days_60d, current_avg_daily_60d,
                     score_base, score, ai_justification, trigger_details, opportunity_kind)
                VALUES (%s, %s, 'pending', NOW(), NOW(), %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s)
                RETURNING id
            """, (cid, PRODUCT, total, days, avg, total, days, avg, r["score"], r["score"], build_justification(r),
                  json.dumps(build_trigger_details(r)), r["kind"]))
            opp_id = cursor.fetchone()[0]
            log(f"✅ Oportunidad ID {opp_id} ({r['kind']}/{r['priority']}) creada para centro {cid} (score: {r['score']})")
            new_opportunities += 1
            if has_brief(r):
                pending_briefs.append((opp_id, cid, r))

        conn.commit()
        log(f"Total nuevas oportunidades: {new_opportunities} | refrescadas: {refreshed} | expiradas: {expired}")

        # ── After the main commit: if OpenRouter fails, the opportunities are already saved
        write_briefs(conn, cursor, pending_briefs, generate_brief, signature)

    except Exception as e:
        log(f"Error en detección de retención: {e}", "ERROR")
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    run_retention_detection(dry_run="--dry-run" in sys.argv, calibrate="--calibrate" in sys.argv,
                            dry_run_brief="--brief" in sys.argv)
