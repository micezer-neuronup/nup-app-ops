# ────── Documented ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Retention pools: which paying centres CS should call, and why.
# ── Three sources per centre: the profile risk of Product (retention/risk_model.py, from analytics.center_profile), the invoices
# ── (billing.center_billing: when the plan ends and how much the centre paid) and the usage (analytics.daily_stats).
# ── Universe: paying centres sold by hand (manual) or with a Stripe annual plan. Stripe monthly goes to Marketing automations.
# ── Two kinds, one per centre (renewal goes first):
# ──   renewal ("Renovación en riesgo"): the plan ends soon (or just ended) and the centre is at risk (profile band or usage).
# ──   adoption ("Adopción de sesiones"): uses activities (or prints them) but barely sessions: training to move to sessions.
# ── Centres of Product's control group are left out until risk_model.CONTROL_UNTIL (they must not get any action).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from datetime import date

from shared.scoring import WINDOW_DAYS, TREND_DAYS, COOLDOWN_DAYS, percentile_of
from retention.risk_model import profile_risk, is_control, MODEL_VERSION


# ────── Script configuration ────────────────────────────────────────────────────────────────────────────────────────────────────
# ── RENEWAL_AHEAD_DAYS / RENEWAL_OVERDUE_DAYS: renewal window, from the end of the paid plan (paid_until_platform of the invoices;
# ──   if there is none, the renewal date Amplitude knows). Overdue ones are centres whose plan ended and may still be using it.
# ── RENEWAL_URGENT_DAYS: renewal in this many days or less (or overdue) is high priority.
# ── WEAK_NO_LOGIN_DAYS / WEAK_DROP: weak usage = no login in WEAK_NO_LOGIN_DAYS days, or active days of the last TREND_DAYS
# ──   at or below WEAK_DROP of the previous TREND_DAYS (0.5 = a drop of 50% or more; only with WEAK_MIN_PREVIOUS days before).
# ── A centre enters renewal with a high band, a medium band with a team (MEDIUM_MIN_EMPLOYEES or more) or weak usage.
# ── ADOPTION_*: in the window, at least ADOPTION_MIN_DAYS active days and ADOPTION_MIN_ACTIVITIES activities started or
# ──   downloaded, and at most ADOPTION_MAX_SESSIONS sessions started.
# ── INTERNAL_CENTERS: NeuronUP's own centres (Product leaves them out). Pending: the list from Product.
# ── To compare other values against the real data: retention_detector.py --dry-run --calibrate.
# ── Same values in the texts of dashboard/components/opp-dashboard/retention/config.ts (constant T): change both.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
RENEWAL_AHEAD_DAYS = 90
RENEWAL_OVERDUE_DAYS = 30
RENEWAL_URGENT_DAYS = 30
WEAK_NO_LOGIN_DAYS = 30
WEAK_DROP = 0.5
WEAK_MIN_PREVIOUS = 4
MEDIUM_MIN_EMPLOYEES = 2
ADOPTION_MIN_DAYS = 8
ADOPTION_MIN_ACTIVITIES = 30
ADOPTION_MAX_SESSIONS = 5
INTERNAL_CENTERS = set()

SEGMENT_GROUP_MIN = 15  # Product's approximate segment: a parent with this many active centres or more is a big group


# ────── Data ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── One query: the universe with its invoices, profile, HubSpot segment and usage.
# ──   live: subscriptions active / past_due (trials out). Manual = source 'backend'; Stripe annual = an item with interval 'year'.
# ──   recent_manual: manual centres without a live subscription whose plan ended in the overdue window (they may still use it:
# ──     the state of the manual subscriptions is not reliable, the invoices are).
# ── last_login: the latest of daily_stats (days with logins) and last_company_login of Amplitude.
# ── parent_size: centres with an active subscription (Amplitude) under the same parent_id, for the approximate segment.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def fetch_centres(cursor):
    cursor.execute("""
        WITH live AS (
            SELECT s.nup_center_id AS cid,
                   bool_or(s.source = 'backend') AS manual,
                   bool_or(s.source = 'stripe' AND si.billing_interval = 'year') AS stripe_annual
            FROM core.subscriptions s
            LEFT JOIN core.subscription_items si ON si.subscription_id = s.subscription_id
            WHERE s.current_state IN ('active', 'past_due')
            GROUP BY 1
        ),
        recent_manual AS (
            SELECT DISTINCT s.nup_center_id AS cid
            FROM core.subscriptions s
            JOIN billing.center_billing cb ON cb.nup_center_id = s.nup_center_id
            WHERE s.source = 'backend'
              AND cb.paid_until_platform BETWEEN CURRENT_DATE - %(overdue)s AND CURRENT_DATE
        ),
        universe AS (
            SELECT cid, manual, stripe_annual, true AS live FROM live WHERE manual OR stripe_annual
            UNION ALL
            SELECT r.cid, true, false, false FROM recent_manual r WHERE NOT EXISTS (SELECT 1 FROM live l WHERE l.cid = r.cid)
        ),
        usage AS (
            SELECT d.center_id AS cid,
                   COUNT(*) FILTER (WHERE d.total_logins > 0) AS active_days,
                   COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date >= CURRENT_DATE - %(trend)s) AS days_recent,
                   COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date <  CURRENT_DATE - %(trend)s) AS days_previous,
                   COALESCE(SUM(d.activities_started), 0) AS activities,
                   COALESCE(SUM(d.exercises_downloaded + d.materials_downloaded), 0) AS downloads,
                   COALESCE(SUM(d.sessions_started), 0) AS sessions_started,
                   COALESCE(SUM(d.sessions_finished), 0) AS sessions_finished,
                   COALESCE(SUM(d.reports_created), 0) AS reports,
                   COALESCE(MAX(d.active_therapists), 0) AS therapists_max
            FROM analytics.daily_stats d
            WHERE d.stat_date >= CURRENT_DATE - %(window)s
              AND d.center_id IN (SELECT cid FROM universe)
            GROUP BY 1
        ),
        last_login AS (
            SELECT d.center_id AS cid, MAX(d.stat_date) AS last_day
            FROM analytics.daily_stats d
            WHERE d.total_logins > 0 AND d.center_id IN (SELECT cid FROM universe)
            GROUP BY 1
        ),
        parents AS (
            SELECT parent_id, COUNT(*) AS size
            FROM analytics.center_profile
            WHERE parent_id IS NOT NULL AND subscription_status = 'active'
            GROUP BY 1
        )
        SELECT u.cid, u.manual, u.stripe_annual, u.live,
               cb.paid_until_platform, cb.billing_status, cb.net_invoiced_eur_12m, cb.pending_payment, cb.last_invoice_date,
               c.segment,
               p.center_id IS NOT NULL AS has_profile, p.num_employees, p.num_patients, p.parent_id, p.center_type,
               p.country_code, p.subscription_kind, p.subscription_interval, p.subscription_status,
               p.subscription_current_period_end, p.first_subscription_created_at, p.last_company_login,
               COALESCE(pa.size, 0) AS parent_size,
               COALESCE(us.active_days, 0) AS active_days, COALESCE(us.days_recent, 0) AS days_recent,
               COALESCE(us.days_previous, 0) AS days_previous, COALESCE(us.activities, 0) AS activities,
               COALESCE(us.downloads, 0) AS downloads, COALESCE(us.sessions_started, 0) AS sessions_started,
               COALESCE(us.sessions_finished, 0) AS sessions_finished, COALESCE(us.reports, 0) AS reports,
               COALESCE(us.therapists_max, 0) AS therapists_max, ll.last_day
        FROM universe u
        LEFT JOIN billing.center_billing cb ON cb.nup_center_id = u.cid
        LEFT JOIN core.centers c ON c.nup_center_id = u.cid
        LEFT JOIN analytics.center_profile p ON p.center_id = u.cid
        LEFT JOIN parents pa ON pa.parent_id = p.parent_id
        LEFT JOIN usage us ON us.cid = u.cid
        LEFT JOIN last_login ll ON ll.cid = u.cid
    """, {"overdue": RENEWAL_OVERDUE_DAYS, "trend": TREND_DAYS, "window": WINDOW_DAYS})

    names = [d[0] for d in cursor.description]
    centres = {}
    for row in cursor.fetchall():
        r = dict(zip(names, row))
        centres[str(r.pop("cid"))] = r
    return centres


# ────── Segment ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── The Sales segment of HubSpot (centers.segment) when it is filled. If not, Product's approximate rules (sheet "Segmentos de
# ── Ventas"): with a parent, a group of SEGMENT_GROUP_MIN+ active centres is Enterprise (hospital in a group: hospital network),
# ── the rest a small group; without a parent, Stripe is Self-Service, research institution Enterprise education, university
# ── Mid-Market education, hospital Mid-Market hospital and the rest of manual ones Mid-Market SMEs.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def segment_of(r):
    if r.get("segment"):
        return r["segment"], "hubspot"
    if not r["has_profile"]:
        return None, None
    center_type = (r.get("center_type") or "").lower()
    if r.get("parent_id"):
        if center_type == 'hospital':
            seg = "Enterprise · Redes hospitalarias"
        elif r["parent_size"] >= SEGMENT_GROUP_MIN:
            seg = "Enterprise · Grandes grupos (15+ centros)"
        else:
            seg = "Mid-Market · Grupos de menos de 15 centros"
    elif (r.get("subscription_kind") or "").lower() == 'stripe':
        seg = "Self-Service"
    elif center_type == 'research_institution':
        seg = "Enterprise · Educación e investigación"
    elif center_type == 'university':
        seg = "Mid-Market · Educación"
    elif center_type == 'hospital':
        seg = "Mid-Market · Hospitales individuales"
    else:
        seg = "Mid-Market · PYMES y sociedades"
    return seg, "aprox"


# ────── Usage and renewal ───────────────────────────────────────────────────────────────────────────────────────────────────────
def days_since_login(r, today):
    days = [d for d in (r.get("last_day"), r["last_company_login"].date() if r.get("last_company_login") else None) if d]
    return (today - max(days)).days if days else None


def weak_usage(r):
    """(weak, reason): no login in WEAK_NO_LOGIN_DAYS days, or active days dropped WEAK_DROP or more."""
    no_login = r["days_since_login"]
    if no_login is None or no_login >= WEAK_NO_LOGIN_DAYS:
        return True, ("Sin conexiones registradas" if no_login is None else f"{no_login} días sin conectarse")
    previous, recent = r["days_previous"], r["days_recent"]
    if previous >= WEAK_MIN_PREVIOUS and recent <= previous * WEAK_DROP:
        return True, f"Días con conexión: {recent} en el último mes frente a {previous} el anterior"
    return False, None


def renewal_of(r):
    """(date, source): end of the paid plan from the invoices; if there is none, the renewal date Amplitude knows."""
    if r.get("paid_until_platform"):
        return r["paid_until_platform"], "facturas"
    if r.get("subscription_current_period_end"):
        return r["subscription_current_period_end"].date(), "amplitude"
    return None, None


# ────── Kinds ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── renewal: renewal between RENEWAL_OVERDUE_DAYS ago and RENEWAL_AHEAD_DAYS ahead, and high band, medium band with a team,
# ──   or weak usage. High priority: renewal in RENEWAL_URGENT_DAYS or less (or overdue), or high band with weak usage.
# ──   Score: expected loss = probability x invoiced in 12 months, as a percentile of the renewal candidates (0-100).
# ──   Without profile there is no probability: only weak usage brings it in, with the median probability for the score.
# ──   Without invoices in 12 months, the median amount. Centres billed through their parent stay out (see build_pool).
# ── adoption: see ADOPTION_*. High priority with a medium / high band (since 03/12/2026 a team alone no longer counts:
# ──   286 of 480 were high). Score: 70% invoiced + 30% activities
# ──   (percentiles of the adoption candidates).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def build_pool(centres, today=None):
    today = today or date.today()
    scored, controls = {}, 0
    for cid, r in centres.items():
        if cid in INTERNAL_CENTERS:
            continue
        risk = profile_risk(r, today) if r["has_profile"] else None
        if risk and is_control(cid, risk["band"], today):
            controls += 1
            continue
        r = {**r, "risk": risk, "band": risk["band"] if risk else None}
        r["days_since_login"] = days_since_login(r, today)
        r["weak"], r["weak_reason"] = weak_usage(r)
        r["renewal_date"], r["renewal_source"] = renewal_of(r)
        r["days_to_renewal"] = (r["renewal_date"] - today).days if r["renewal_date"] else None
        r["segment_name"], r["segment_source"] = segment_of(r)
        r["employees"] = r.get("num_employees")
        r["invoiced_12m"] = float(r.get("net_invoiced_eur_12m") or 0)
        r["kind"], r["eligible"], r["priority"], r["check_reasons"] = None, False, None, []

        employees = r["employees"] or 0
        in_window = (r["days_to_renewal"] is not None
                     and -RENEWAL_OVERDUE_DAYS <= r["days_to_renewal"] <= RENEWAL_AHEAD_DAYS)
        at_risk = (r["band"] == 'alto' or (r["band"] == 'medio' and employees >= MEDIUM_MIN_EMPLOYEES) or r["weak"])
        touched = r["activities"] + r["downloads"]
        # ── A centre of an organisation without invoices of its own is billed through its parent: the renewal is the parent's
        # ──   (prod 03/12/2026: 41 renewals of this kind, the date from Amplitude, all of them low band with weak usage).
        billed_by_parent = bool(r.get("parent_id")) and str(r["parent_id"]) != str(cid) and r["invoiced_12m"] == 0
        if in_window and at_risk and not billed_by_parent:
            r["kind"], r["eligible"] = 'renewal', True
            urgent = r["days_to_renewal"] <= RENEWAL_URGENT_DAYS
            r["priority"] = 'alta' if urgent or (r["band"] == 'alto' and r["weak"]) else 'media'
        elif (r["active_days"] >= ADOPTION_MIN_DAYS and touched >= ADOPTION_MIN_ACTIVITIES
              and r["sessions_started"] <= ADOPTION_MAX_SESSIONS):
            r["kind"], r["eligible"] = 'adoption', True
            r["priority"] = 'alta' if r["band"] in ('alto', 'medio') else 'media'
        r["track_reason"] = track_reason(r)
        scored[cid] = r

    _score(scored)
    return scored, controls


def _score(scored):
    renewal = [r for r in scored.values() if r["kind"] == 'renewal']
    probs = sorted(r["risk"]["prob"] for r in renewal if r["risk"])
    median_prob = probs[len(probs) // 2] if probs else 0.0
    # ── Without invoices in 12 months (multi-year plan, or no Zoho invoices) the amount is the median of the candidates:
    # ──   with 0 they all tied at the bottom of the list.
    amounts = sorted(r["invoiced_12m"] for r in renewal if r["invoiced_12m"] > 0)
    median_amount = amounts[len(amounts) // 2] if amounts else 0.0
    for r in renewal:
        r["invoiced_estimated"] = r["invoiced_12m"] <= 0
        amount = median_amount if r["invoiced_estimated"] else r["invoiced_12m"]
        r["expected_loss"] = round((r["risk"]["prob"] if r["risk"] else median_prob) * amount, 2)
    losses = sorted(r["expected_loss"] for r in renewal)
    for r in renewal:
        r["score"] = int(round(100 * percentile_of(r["expected_loss"], losses)))

    adoption = [r for r in scored.values() if r["kind"] == 'adoption']
    invoiced = sorted(r["invoiced_12m"] for r in adoption)
    touched = sorted(r["activities"] + r["downloads"] for r in adoption)
    for r in adoption:
        r["score"] = int(round(100 * (0.7 * percentile_of(r["invoiced_12m"], invoiced)
                                      + 0.3 * percentile_of(r["activities"] + r["downloads"], touched))))
    for r in scored.values():
        r.setdefault("score", 0)


def track_reason(r):
    if r["kind"] == 'renewal':
        d = r["days_to_renewal"]
        when = f"Renueva en {d} días" if d > 0 else ("Renueva hoy" if d == 0 else f"Renovación vencida hace {-d} días")
        parts = [when]
        if r["band"] in ('alto', 'medio'):
            parts.append(f"riesgo {r['band']} ({round(r['risk']['prob'] * 100)}%)")
        if r["weak"]:
            parts.append(r["weak_reason"][0].lower() + r["weak_reason"][1:])
        return " · ".join(parts)
    if r["kind"] == 'adoption':
        return (f"{r['activities'] + r['downloads']} actividades (iniciadas o descargadas) y {r['sessions_started']} "
                f"sesiones en {WINDOW_DAYS} días")
    return None


def thresholds():
    return {
        "window_days": WINDOW_DAYS,
        "trend_days": TREND_DAYS,
        "renewal_ahead_days": RENEWAL_AHEAD_DAYS,
        "renewal_overdue_days": RENEWAL_OVERDUE_DAYS,
        "renewal_urgent_days": RENEWAL_URGENT_DAYS,
        "weak_no_login_days": WEAK_NO_LOGIN_DAYS,
        "weak_drop": WEAK_DROP,
        "medium_min_employees": MEDIUM_MIN_EMPLOYEES,
        "adoption_min_days": ADOPTION_MIN_DAYS,
        "adoption_min_activities": ADOPTION_MIN_ACTIVITIES,
        "adoption_max_sessions": ADOPTION_MAX_SESSIONS,
        "cooldown_days": COOLDOWN_DAYS,
        "model_version": MODEL_VERSION,
    }
