# ────── Documented ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import os
import requests
from datetime import datetime
from pathlib import Path
from dotenv import load_dotenv

# ────── Env configuration ───────────────────────────────────────────────────────────────────────────────────────────────────────
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
env_path = Path(__file__).resolve().parent.parent.parent.parent / ".env.development"
load_dotenv(dotenv_path=env_path)

# ────── Ops API configuration ───────────────────────────────────────────────────────────────────────────────────────────────────
# ── Url to the subscripcions endpoint
# ── API Token for authentication
# ── MAX_PAGES is set to limit the amount of pages we fetch.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
OPS_API_URL = os.getenv('OPS_API_URL', 'https://api.neuronup.com/ops/subscriptions')
OPS_API_TOKEN = os.getenv('OPS_API_TOKEN')
MAX_PAGES = 1000 

# ────── Access levels ───────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Every subscription gets one access level. A center takes the best level of all its subscriptions.
# ── Stripe: current_state from the subscriptions table is reliable (active/past_due → verified, trial → trial).
# ── Manual: current_state is inferred from dates that are often outdated, and the Ops API status is only the
# ── type of access (active/trial), never cancelled. So we read the Ops API payload directly:
# ──   canceledAt set and the period already ended (or no date) → none (cancelled).
# ──   canceledAt set but the period still running            → cancelling (cancelled, still has access).
# ──   not cancelled and period in the future or no date      → verified (trial if status is trial).
# ──   not cancelled and period already ended                 → unverified (has access, state unknown).
# ── canceledAt can also be outdated: a center that uses tests goes in whatever its level, the level only says
# ── what has to be checked (see scoring.py).
# ── LEVEL_RANK orders the levels to pick the best one per center.
# ── FEATURE_NOW_LEVELS: levels where the center can use the feature today and we trust it (has it now).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
LEVEL_RANK = {'verified': 4, 'cancelling': 3, 'unverified': 2, 'trial': 1, 'none': 0}
FEATURE_NOW_LEVELS = {'verified', 'trial'}
STRIPE_VERIFIED_STATES = {'active', 'past_due'}


class OpsApiError(Exception):
    pass


def log(msg, level="INFO"):
    print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] [{level}] {msg}", flush=True)


def parse_date(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).date()
    except ValueError:
        return None


# ────── Ops API subscriptions fetch ─────────────────────────────────────────────────────────────────────────────────────────────
# ── Check the Token to proceed or not.
# ── While pages is <= MAX_PAGES, we fetch all subscriptions in page (no kind filter: we want all of them).
# ── For each sub we keep what we need: kind, status, center id, canceledAt, currentPeriodEnd, the features and the Stripe id.
# ── We then increment the page inside the loop to fetch the next page.
# ── When we fetch an empty page, we break the loop.
# ── Any failure (no token, failed page, exception, MAX_PAGES reached) raises OpsApiError so the caller stops.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def fetch_ops_subscriptions():

    if not OPS_API_TOKEN:
        raise OpsApiError("OPS_API_TOKEN not set. Cannot fetch features.")

    subscriptions = {}
    page = 1

    try:
        while page <= MAX_PAGES:
            r = requests.get(
                f"{OPS_API_URL}?page={page}",
                headers={"X-Api-Token": OPS_API_TOKEN, "Content-Type": "application/json"},
                timeout=30
            )
            if not r.ok:
                raise OpsApiError(f"Ops API page {page} failed: {r.status_code}")

            subs = r.json()
            if not subs:
                break 

            for s in subs:
                subscriptions[s.get('id')] = {
                    "kind": s.get('kind'),
                    "status": s.get('status'),
                    "center_id": str((s.get('center') or {}).get('id')),
                    "canceled_at": parse_date(s.get('canceledAt')),
                    "period_end": parse_date(s.get('currentPeriodEnd')),
                    "features": {f.get('identifier') for f in (s.get('features') or []) if f.get('identifier')},
                    "stripe_id": s.get('stripeSubscriptionId'),
                }

            page += 1
        
        if page > MAX_PAGES:
            raise OpsApiError(f"MAX_PAGES ({MAX_PAGES}) reached — pagination may be incomplete!")

        log(f"Ops API: fetched {len(subscriptions)} subscriptions ({page - 1} pages)")
        return subscriptions

    except OpsApiError:
        raise
    except Exception as e:
        raise OpsApiError(f"Ops API fetch error: {e}") from e


def manual_level(sub, today):
    if sub["canceled_at"]:
        return 'cancelling' if sub["period_end"] and sub["period_end"] >= today else 'none'
    if sub["period_end"] is None or sub["period_end"] >= today:
        return 'trial' if sub["status"] == 'trial' else 'verified'
    return 'unverified'


# ── A short Stripe subscription (TRIAL_MAX_DAYS or less) that ended without the centre ever being invoiced was a trial
# ──   (trial_canceled, or the trial ended and the first payment never went through): it counts as 'trial', not 'none'.
# ──   Otherwise its usage (done during the trial) sent the centre to Revisar. Prod 03/12/2026: 10 of the 14 'sin
# ──   suscripción activa' in Assessment, lasting 7 to 31 days. The length keeps old customers out of the rule when
# ──   their invoices are older than the billing history.
TRIAL_MAX_DAYS = 31


def stripe_level(state, ended_trial=False):
    if state in STRIPE_VERIFIED_STATES:
        return 'verified'
    if state == 'trial' or ended_trial:
        return 'trial'
    return 'none'


# ────── Center access ───────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── fetch_ops_subscriptions is called to obtain every subscription with its features.
# ── For stripe subs we read current_state from the subscriptions table (backend_subscription_id = Ops id).
# ── For manual subs we use manual_level with the Ops API payload (see Access levels above).
# ── Per center we keep:
# ──   level: the best access level of all its subscriptions.
# ──   feature_level: the best access level of the subscriptions that include the feature.
# ──   had_feature: the feature is (or was) on any of its subscriptions.
# ──   subs: level, features and Stripe id of each subscription (shared/plans.py builds the plan of the center from them).
# ── feature can be one feature or a set (any of them counts), or None for modules that don't depend on a feature
# ── (sessions): then only level is used.
# ── If the Ops API fails, OpsApiError propagates: we never continue without knowing who has test_all (fail-closed).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def load_center_access(cursor, feature='test_all'):

    ops_subs = fetch_ops_subscriptions()
    wanted = {feature} if isinstance(feature, str) else set(feature or ())

    cursor.execute("""
        SELECT backend_subscription_id, current_state,
               current_state IN ('canceled', 'trial_canceled')
               AND cancelation_date - start_date <= make_interval(days => %s) AS short_ended
        FROM subscriptions
        WHERE backend_subscription_id IS NOT NULL AND source <> 'backend'
    """, (TRIAL_MAX_DAYS,))
    stripe_states, short_ended = {}, set()
    for backend_sub_id, state, short in cursor.fetchall():
        try:
            stripe_states[int(backend_sub_id)] = state
            if short:
                short_ended.add(int(backend_sub_id))
        except (TypeError, ValueError):
            continue

    # ── Centres with at least one valid invoice (same exclusions as billing.center_billing)
    cursor.execute("""
        SELECT DISTINCT nup_center_id FROM billing.invoices
        WHERE hubspot_deleted_at IS NULL AND status NOT IN ('void', 'cancelled', 'draft') AND nup_center_id IS NOT NULL
    """)
    invoiced = {str(c) for (c,) in cursor.fetchall()}

    today = datetime.now().date()
    access = {}
    for sub_id, sub in ops_subs.items():
        if sub["center_id"] in (None, 'None'):
            continue
        level = (manual_level(sub, today) if sub["kind"] == 'manual'
                 else stripe_level(stripe_states.get(sub_id),
                                   sub_id in short_ended and sub["center_id"] not in invoiced))
        a = access.setdefault(sub["center_id"], {"level": 'none', "feature_level": 'none', "had_feature": False,
                                                 "subs": []})
        a["subs"].append({"level": level, "features": sub["features"], "stripe_id": sub["stripe_id"]})
        if LEVEL_RANK[level] > LEVEL_RANK[a["level"]]:
            a["level"] = level
        # ── An ended trial keeps the centre out like a trial, but it never means it has the feature now (converted)
        ended_trial = sub["kind"] != 'manual' and level == 'trial' and stripe_states.get(sub_id) != 'trial'
        if wanted & sub["features"]:
            a["had_feature"] = True
            if not ended_trial and LEVEL_RANK[level] > LEVEL_RANK[a["feature_level"]]:
                a["feature_level"] = level

    inherit_parent_access(cursor, access)

    by_level = {}
    for a in access.values():
        by_level[a["level"]] = by_level.get(a["level"], 0) + 1
    has_now = sum(1 for a in access.values() if a["feature_level"] in FEATURE_NOW_LEVELS)
    log(f"Acceso por centro: {by_level}" + (f" | Con {'/'.join(sorted(wanted))} ahora: {has_now}" if wanted else ""))
    return access


# ── Centres of an organisation (parent_id of the Amplitude profile, analytics.center_profile) work under the parent's
# ── subscription: in prod (03/12/2026) 27 centres of one organisation went to Revisar of Sesiones with their own outdated
# ── manual subscriptions, and 41 centres with a parent had no invoices of their own. A centre takes the parent's level
# ── (and feature level) when it is better than its own; without paid subscriptions of its own it also takes the parent's
# ── subscriptions, so its plan is the parent's. via_parent keeps the parent id.
def inherit_parent_access(cursor, access):
    cursor.execute("""
        SELECT center_id, parent_id FROM analytics.center_profile
        WHERE parent_id IS NOT NULL AND parent_id <> center_id
    """)
    inherited = 0
    for cid, parent in cursor.fetchall():
        p = access.get(str(parent))
        if not p:
            continue
        a = access.setdefault(str(cid), {"level": 'none', "feature_level": 'none', "had_feature": False, "subs": []})
        changed = False
        if LEVEL_RANK[p["level"]] > LEVEL_RANK[a["level"]]:
            a["level"], changed = p["level"], True
        if LEVEL_RANK[p["feature_level"]] > LEVEL_RANK[a["feature_level"]]:
            a["feature_level"], changed = p["feature_level"], True
        a["had_feature"] = a["had_feature"] or p["had_feature"]
        if changed:
            if not any(s["level"] in ('verified', 'cancelling', 'unverified') for s in a["subs"]):
                a["subs"] = list(p["subs"])
            a["via_parent"] = str(parent)
            inherited += 1
    log(f"Centros con el acceso de su organización (parent_id): {inherited}")


# ── Revisar, one opportunity per organisation: when the parent is not verified either, all its centres went to Revisar
# ── (prod 03/12/2026: 27 centres of organisation 36186, each with its own outdated manual subscription). The centres to
# ── review of the same organisation (parent_id, or the parent itself) are grouped: the one with the highest score keeps
# ── the opportunity with org_parent_id and org_centres (every centre of the group); the others stop being eligible (their
# ── pending opportunities expire). is_review(r) says which rows are reviews in the module.
def collapse_review_by_parent(cursor, scored, is_review):
    cursor.execute("""
        SELECT center_id, parent_id FROM analytics.center_profile
        WHERE parent_id IS NOT NULL AND parent_id <> center_id
    """)
    parents = {str(c): str(p) for c, p in cursor.fetchall()}
    groups = {}
    for cid, r in scored.items():
        if r["eligible"] and is_review(r):
            groups.setdefault(parents.get(cid, cid), []).append(cid)
    collapsed = 0
    for parent, cids in groups.items():
        if len(cids) < 2:
            continue
        cids.sort(key=lambda c: scored[c]["score"], reverse=True)
        head = scored[cids[0]]
        head["org_parent_id"], head["org_centres"] = parent, cids
        for cid in cids[1:]:
            scored[cid]["eligible"], scored[cid]["collapsed_into"] = False, cids[0]
            collapsed += 1
    if collapsed:
        log(f"Revisar por organización: {collapsed} centros agrupados en {sum(1 for c in groups.values() if len(c) > 1)}")


def org_note(r):
    centres = r.get("org_centres")
    if not centres:
        return ""
    return (f" Organización {r['org_parent_id']}: {len(centres)} centros en la misma situación "
            f"({', '.join(centres[:10])}{'…' if len(centres) > 10 else ''}).")


# ── Centers that have the feature today on a subscription we trust (the daily job marks them 'converted').
def centers_with_feature_now(access):
    return {cid for cid, a in access.items() if a["feature_level"] in FEATURE_NOW_LEVELS}
