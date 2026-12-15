# ────── Documented ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Plans: which plan each center has (from its features and products), which plan to offer it, and whether the features
# ── of each Stripe subscription match its products. The catalogue is PRODUCTOS.md (copied from nup-hubspot-sales
# ── LINK_DE_PAGO.md, Stripe Entitlements of 02/12/2026): if the catalogue changes, change PRODUCTOS.md and this file.
# ── Only what is sold (the new plans in HubSpot) is ever offered. If a case is not clear, no offer is made.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
from shared.scoring import WINDOW_DAYS, MIN_TESTS


# ────── Catalogue ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── PLAN_FEATURES: the 9 plans sold today and the features each one gives (Stripe Entitlements).
# ── LEGACY_FEATURES: old products (plans and add-ons), still alive in many subscriptions but not sold anymore.
# ── NO_FEATURE_PRODUCTS: products without features (one-off payments); they don't change the expected features.
# ── CUSTOM_FEATURES / CUSTOM_PREFIXES: features made for specific centers, not in Stripe. Ignored when comparing.
# ── PLAN_NAME: (family, tier) → plan name. Families: complete, rehab, assessment. Tiers: basic < professional_pro < pro.
# ── Enterprise has no fixed price nor family variants (the sales rep negotiates it): more than 4 professionals.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
PLAN_FEATURES = {
    'NeuronUP Basic': {'activity_basic', 'test_basic'},
    'NeuronUP Pro': {'activity_all', 'test_all', 'statistic', 'employee_4'},
    'NeuronUP Professional Pro': {'activity_all', 'test_all', 'statistic'},
    'NeuronUP Rehab Basic': {'activity_basic'},
    'NeuronUP Rehab Pro': {'activity_all', 'statistic', 'employee_4'},
    'NeuronUP Rehab Professional Pro': {'activity_all', 'statistic'},
    'NeuronUP Assessment Basic': {'test_basic'},
    'NeuronUP Assessment Pro': {'test_all', 'statistic', 'employee_4'},
    'NeuronUP Assessment Professional Pro': {'test_all', 'statistic'},
}
LEGACY_FEATURES = {
    'Adults + Kids': {'activity_all'},
    'Adults digital': {'adults_digital'},
    'Kids digital': {'kids_digital'},
    'Adults + Kids digital': {'adults_kids_digital'},
    'Adults paper': {'adults_paper'},
    'Kids paper': {'kids_paper'},
    'Adults + Kids paper': {'adults_kids_paper'},
    'Statistics': {'statistic'},
    'All Tests': {'test_all'},
    'Extra Professional': {'extra_employee'},
}
PRODUCT_FEATURES = {**PLAN_FEATURES, **LEGACY_FEATURES}
NO_FEATURE_PRODUCTS = {'Onboarding', 'Nup2GO', 'Training'}
CUSTOM_FEATURES = {'extra_grupo5', 'extra_barranquilla', 'proximamente'}
CUSTOM_PREFIXES = ('investigacion_', 'extras_')

ACTIVITY_FEATURES = {'activity_all', 'activity_basic', 'adults_digital', 'kids_digital', 'adults_kids_digital',
                     'adults_paper', 'kids_paper', 'adults_kids_paper'}
TEST_FEATURES = {'test_all', 'test_basic'}
NEW_ONLY_FEATURES = {'activity_basic', 'test_basic', 'employee_4'}
LEGACY_ONLY_FEATURES = ACTIVITY_FEATURES - {'activity_all', 'activity_basic'} | {'extra_employee'}

PLAN_NAME = {
    ('complete', 'basic'): 'NeuronUP Basic',
    ('complete', 'professional_pro'): 'NeuronUP Professional Pro',
    ('complete', 'pro'): 'NeuronUP Pro',
    ('rehab', 'basic'): 'NeuronUP Rehab Basic',
    ('rehab', 'professional_pro'): 'NeuronUP Rehab Professional Pro',
    ('rehab', 'pro'): 'NeuronUP Rehab Pro',
    ('assessment', 'basic'): 'NeuronUP Assessment Basic',
    ('assessment', 'professional_pro'): 'NeuronUP Assessment Professional Pro',
    ('assessment', 'pro'): 'NeuronUP Assessment Pro',
}
ENTERPRISE = 'NeuronUP Enterprise'
TIER_RANK = {'basic': 1, 'professional_pro': 2, 'pro': 3, 'enterprise': 4}
FAMILY_TEXT = {'complete': 'Completo', 'rehab': 'Rehab', 'assessment': 'Assessment'}

# ── PLAN_LEVELS: access levels whose subscriptions make the plan of the center (see ops_filter.py). Trials are not a plan.
# ── PRO_MAX_PROFESSIONALS: professionals included in Pro; more is Enterprise.
# ── USE_MIN_TESTS / USE_MIN_ACTIVITIES: in the window, what counts as "uses tests / activities" for an offer
# ──   (tests: the shared floor of Assessment; activities: the same as the adoption of Retention).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
PLAN_LEVELS = {'verified', 'cancelling', 'unverified'}
PRO_MAX_PROFESSIONALS = 4
USE_MIN_TESTS = MIN_TESTS
USE_MIN_ACTIVITIES = 30


def clean(features):
    return {f for f in (features or ()) if f not in CUSTOM_FEATURES and not f.startswith(CUSTOM_PREFIXES)}


# ────── Plan of a center ────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── features: union of the features of its paid subscriptions. products: names of its Stripe products (if any).
# ── invoice_catalogue: catalogue ('2026' / 'legacy') of the plan of its last Zoho invoice (manual subscriptions).
# ── family: complete (activities and tests), rehab (activities) or assessment (tests).
# ── generation: '2026' (new plan) or 'legacy'. Features alone can't always tell them apart (activity_all + test_all + statistic
# ──   is Professional Pro or legacy Adults + Kids + All Tests + Statistics), so the order is: Stripe product, features that
# ──   only exist in one of them, the last invoice. If none says it, generation is None.
# ── tier: only for new plans: pro (employee_4), professional_pro (full activities or tests), basic (reduced ones).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def describe_plan(features, products=(), invoice_catalogue=None):
    f = clean(features)
    products = set(products or ())
    has_act, has_tests = bool(f & ACTIVITY_FEATURES), bool(f & TEST_FEATURES)
    family = ('complete' if has_act and has_tests else 'rehab' if has_act else 'assessment' if has_tests else None)

    if products & PLAN_FEATURES.keys():
        generation = '2026'
    elif products & LEGACY_FEATURES.keys():
        generation = 'legacy'
    elif f & NEW_ONLY_FEATURES:
        generation = '2026'
    elif f & LEGACY_ONLY_FEATURES:
        generation = 'legacy'
    elif invoice_catalogue in ('2026', 'legacy'):
        generation = invoice_catalogue
    else:
        generation = None

    tier = None
    if generation == '2026' and family:
        tier = ('pro' if 'employee_4' in f
                else 'professional_pro' if f & {'activity_all', 'test_all'}
                else 'basic')

    name = PLAN_NAME.get((family, tier)) if tier else None
    if name:
        label = name
    elif generation == 'legacy':
        label = f"Legacy ({FAMILY_TEXT[family]})" if family else "Legacy"
    elif family:
        label = f"{FAMILY_TEXT[family]} (sin identificar)"
    else:
        label = "Sin plan"
    return {"generation": generation, "family": family, "tier": tier, "name": name, "label": label,
            "features": sorted(f)}


# ────── Offer ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Compares what the center has with what it uses and returns the plan to offer (or None) and why.
# ──   family: never smaller. It grows when the center uses what its plan doesn't include (tests or activities).
# ──   tier of a new plan: never lower. professional_pro with 2+ professionals → pro; pro (or professional_pro) with more
# ──     than PRO_MAX_PROFESSIONALS → Enterprise; basic only goes up with very high use (high_use), to the tier its team needs.
# ──   legacy: always a new plan (at renewal it has to change; the old ones are not sold). The tier comes from the team:
# ──     1 professional → professional_pro, 2-4 → pro, more → Enterprise. Without the team size, only extra_employee says 2+.
# ──   not identified (no generation): its features are of full activities / tests (Professional Pro or legacy, the only
# ──     ambiguous case), and both lead to the same offer from the team: 2-4 → Pro, more → Enterprise, 1 → Professional Pro
# ──     only if the family grows (else it may already be the plan it has).
# ── Without family, or if the tier is not clear (team size unknown), there is no offer.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def team_tier(n):
    if n is None:
        return None
    return 'enterprise' if n > PRO_MAX_PROFESSIONALS else 'pro' if n >= 2 else 'professional_pro'


def recommend_offer(plan, professionals=None, uses_activities=False, uses_tests=False, high_use=False):
    family, generation = plan["family"], plan["generation"]
    if not family:
        return None, []
    n = int(professionals) if professionals else None
    reasons = []

    has_act, has_tests = family in ('complete', 'rehab'), family in ('complete', 'assessment')
    if uses_tests and not has_tests:
        reasons.append("Usa tests y su plan no los incluye")
    if uses_activities and not has_act:
        reasons.append("Usa actividades y su plan no las incluye")
    want_act, want_tests = has_act or uses_activities, has_tests or uses_tests
    target_family = 'complete' if want_act and want_tests else 'rehab' if want_act else 'assessment'

    if generation is None:
        target = team_tier(n)
        if not target or (target == 'professional_pro' and target_family == family):
            return None, []
        if n:
            reasons.append(f"{n} profesionales")
    elif generation == 'legacy':
        # ── The tier is the higher of what the team needs and what the legacy plan already includes: a legacy plan with
        # ──   several professionals (employee_4, extra_employee) is never offered Professional Pro, which is for one,
        # ──   even if Amplitude counts fewer professionals (03/12/2026).
        team = team_tier(n)
        floor = 'pro' if {'employee_4', 'extra_employee'} & set(plan["features"]) else None
        options = [t for t in (team, floor) if t]
        if not options:
            return None, []
        target = max(options, key=TIER_RANK.get)
        reasons.insert(0, "Plan legacy: al renovar tiene que pasar a un plan nuevo")
        if n:
            reasons.append(f"{n} profesionales")
        if floor and TIER_RANK[floor] > TIER_RANK.get(team, 0):
            reasons.append("Su plan ya incluye varios profesionales")
    else:
        tier = plan["tier"]
        target = tier
        if tier == 'basic':
            if high_use:
                target = team_tier(n) or 'professional_pro'
                reasons.append("Uso muy alto con un plan Basic")
        elif n and n > PRO_MAX_PROFESSIONALS:
            target = 'enterprise'
            reasons.append(f"{n} profesionales: más de los {PRO_MAX_PROFESSIONALS} de Pro")
        elif n and n >= 2 and tier == 'professional_pro':
            target = 'pro'
            reasons.append(f"{n} profesionales: Professional Pro es para uno")
        if TIER_RANK[target] < TIER_RANK[tier]:
            target = tier

    offer = ENTERPRISE if target == 'enterprise' else PLAN_NAME[(target_family, target)]
    if offer == plan["name"]:
        return None, []
    return offer, reasons


# ────── Expected features ───────────────────────────────────────────────────────────────────────────────────────────────────────
# ── Union of the features of the products of a subscription. None if a product is not in the catalogue (can't compare).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def expected_features(products):
    expected = set()
    for p in products:
        if p in NO_FEATURE_PRODUCTS:
            continue
        if p not in PRODUCT_FEATURES:
            return None
        expected |= PRODUCT_FEATURES[p]
    return expected


def compare_features(products, actual):
    expected = expected_features(products)
    if expected is None:
        return None
    actual = clean(actual)
    missing, extra = sorted(expected - actual), sorted(actual - expected)
    if not missing and not extra:
        return None
    return {"products": sorted(products), "missing": missing, "extra": extra}


# ────── Loaders ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
# ── fetch_products: Stripe products of the given subscriptions (subscription_id = sub_…). Items removed from the subscription
# ──   stay in subscription_items as 'canceled' (an upgrade leaves the old plan there): only the live ones count, unless all
# ──   are canceled (the whole subscription ended).
# ── fetch_invoice_catalogue: catalogue of the NeuronUP plan of the last valid invoice of each center (same exclusions as
# ──   billing.center_billing: void, cancelled, draft and deleted invoices out).
# ── fetch_plan_usage: tests finished and activities started in the window, to know what the center uses.
# ── fetch_professionals: num_employees of the Amplitude profile (analytics.center_profile).
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def fetch_products(cursor, subscription_ids):
    if not subscription_ids:
        return {}
    cursor.execute("""
        SELECT subscription_id, product_name, status IS DISTINCT FROM 'canceled' FROM core.subscription_items
        WHERE subscription_id = ANY(%s) AND product_name IS NOT NULL
    """, (list(subscription_ids),))
    live, every = {}, {}
    for sid, name, is_live in cursor.fetchall():
        every.setdefault(sid, set()).add(name)
        if is_live:
            live.setdefault(sid, set()).add(name)
    return {sid: live.get(sid) or names for sid, names in every.items()}


def fetch_invoice_catalogue(cursor, center_ids):
    cursor.execute("""
        SELECT DISTINCT ON (i.nup_center_id) i.nup_center_id, p.catalogue
        FROM billing.invoices i
        JOIN billing.invoice_items ii ON ii.invoice_number = i.invoice_number AND ii.hubspot_deleted_at IS NULL
        JOIN billing.products p ON p.zoho_item_id = ii.zoho_item_id
        WHERE i.nup_center_id = ANY(%s)
          AND i.hubspot_deleted_at IS NULL
          AND i.status NOT IN ('void', 'cancelled', 'draft')
          AND p.family = 'platform' AND p.catalogue IS NOT NULL
        ORDER BY i.nup_center_id, i.invoice_date DESC
    """, (list(center_ids),))
    return dict(cursor.fetchall())


def fetch_plan_usage(cursor, center_ids):
    cursor.execute("""
        SELECT center_id::text, COALESCE(SUM(tests_finished), 0), COALESCE(SUM(activities_started), 0)
        FROM analytics.daily_stats
        WHERE stat_date >= CURRENT_DATE - %s * INTERVAL '1 day' AND center_id::text = ANY(%s)
        GROUP BY 1
    """, (WINDOW_DAYS, list(center_ids)))
    return {cid: {"tests": int(t), "activities": int(a)} for cid, t, a in cursor.fetchall()}


def fetch_professionals(cursor, center_ids):
    cursor.execute("""
        SELECT center_id::text, num_employees FROM analytics.center_profile
        WHERE center_id::text = ANY(%s) AND num_employees IS NOT NULL
    """, (list(center_ids),))
    return {cid: int(n) for cid, n in cursor.fetchall()}


# ── Plans from the Ops API access (Assessment, Sessions): features of the paid subscriptions of each center (PLAN_LEVELS),
# ── Stripe products of those subscriptions, and the features of each Stripe subscription against its products (mismatch).
def load_center_plans(cursor, access, center_ids):
    center_ids = [cid for cid in center_ids if cid in access]
    subs = {cid: [s for s in access[cid].get("subs", []) if s["level"] in PLAN_LEVELS] for cid in center_ids}
    products = fetch_products(cursor, {s["stripe_id"] for ss in subs.values() for s in ss if s["stripe_id"]})
    catalogue = fetch_invoice_catalogue(cursor, center_ids)

    plans = {}
    for cid in center_ids:
        features, names, mismatch = set(), set(), []
        for s in subs[cid]:
            features |= s["features"]
            sub_products = products.get(s["stripe_id"], set())
            names |= sub_products
            diff = compare_features(sub_products, s["features"]) if sub_products else None
            if diff:
                mismatch.append({"subscription": s["stripe_id"], **diff})
        plans[cid] = {**describe_plan(features, names, catalogue.get(cid)), "products": sorted(names),
                      "mismatch": mismatch}
    return plans


# ── Plans from our database (Retention, which doesn't call the Ops API): features of the items of the live subscriptions.
def load_db_center_plans(cursor, center_ids):
    cursor.execute("""
        SELECT s.nup_center_id, s.source, si.product_name, si.features
        FROM core.subscriptions s
        JOIN core.subscription_items si ON si.subscription_id = s.subscription_id
        WHERE s.current_state IN ('active', 'past_due') AND s.nup_center_id = ANY(%s)
    """, (list(center_ids),))
    features, names = {}, {}
    for cid, source, product, item_features in cursor.fetchall():
        features.setdefault(cid, set()).update(item_features or [])
        if source == 'stripe' and product:
            names.setdefault(cid, set()).add(product)
    catalogue = fetch_invoice_catalogue(cursor, center_ids)
    return {cid: {**describe_plan(features.get(cid, set()), names.get(cid, set()), catalogue.get(cid)),
                  "products": sorted(names.get(cid, set())), "mismatch": []}
            for cid in center_ids}


# ── Offer from the usage of the window (fetch_plan_usage). No offer when the features don't match the products: the plan
# ── itself is in doubt.
def offer_for(plan, professionals, usage, high_use=False):
    if plan["mismatch"]:
        return None, []
    usage = usage or {}
    return recommend_offer(plan, professionals,
                           uses_activities=usage.get("activities", 0) >= USE_MIN_ACTIVITIES,
                           uses_tests=usage.get("tests", 0) >= USE_MIN_TESTS,
                           high_use=high_use)


NO_PLAN = {**describe_plan(set()), "products": [], "mismatch": []}


# ── What goes to trigger_details (the dashboard reads it).
def plan_details(plan, offer=None, reasons=()):
    return {
        "plan": plan["label"],
        "plan_generation": plan["generation"],
        "plan_family": plan["family"],
        "plan_tier": plan["tier"],
        "plan_features": plan["features"],
        "plan_mismatch": plan["mismatch"],
        "offer": offer,
        "offer_reasons": list(reasons),
    }
