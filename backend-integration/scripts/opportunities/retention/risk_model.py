# ────── Profile churn risk (model V1 of Product, 06/11/2026) ────────────────────────────────────────────────────────────────────
# ── Probability that a paying centre churns in the next 12 months, from its profile only (no usage): logistic regression of
# ── Product (sheet "Score de riesgo de baja V1", tab Riesgo) fitted on the 2,895 paying centres active on 01/11/2025 and validated
# ── on the 01/11/2024 cut (AUC 0.75). It says who to look at, not why: the usage and the invoices are added by the detector.
# ── The reference profile (coefficient 0): manual, Spain, inside an organisation, 2 to 10 professionals, senior living facility
# ── and more than 3 years as a customer. Each trait adds its coefficient; prob = 1 / (1 + e^-(intercept + sum)).
# ── If Product refits the model, update COEFFICIENTS and MODEL_VERSION (and check test_risk_model.py with their new values).
# ── Inputs: analytics.center_profile (Amplitude group properties, the same fields Product takes from Intercom).
# ── Pure functions, no database: the tests run them on centres of the sheet.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import math
from datetime import date, datetime

MODEL_VERSION = '2026-11-06'
INTERCEPT = -3.8992

# ── trait: (coefficient, text for CS, the "Motivo para CS" of the sheet)
COEFFICIENTS = {
    'via_stripe_annual':   (-0.0376, "Anual de Stripe"),
    'via_stripe_monthly':  (0.5932, "Mensual de Stripe"),
    'market_brazil':       (0.7772, "Fuera de España (Brasil)"),
    'market_latam':        (1.1038, "Fuera de España (Hispanoamérica)"),
    'market_other':        (0.7734, "Fuera de España (otros países)"),
    'market_europe':       (1.0232, "Fuera de España (resto de Europa)"),
    'org_independent':     (0.8627, "Independiente, sin organización"),
    'prof_one':            (0.7337, "Un solo profesional"),
    'prof_more_than_10':   (-0.0439, "Más de 10 profesionales"),
    'type_association':    (0.2719, "Tipo de centro: asociación"),
    'type_day_center':     (0.4240, "Tipo de centro: centro de día"),
    'type_office':         (0.1207, "Tipo de centro: consulta"),
    'type_education':      (0.5231, "Tipo de centro: educación"),
    'type_foundation':     (-0.1671, "Tipo de centro: fundación"),
    'type_hospital':       (-0.2718, "Tipo de centro: hospital"),
    'type_multidisciplinary': (0.3830, "Tipo de centro: multidisciplinar"),
    'type_rehabilitation': (0.0618, "Tipo de centro: rehabilitación"),
    'type_none':           (0.3836, "Sin tipo de centro"),
    'tenure_1_3_years':    (0.4776, "Entre 1 y 3 años de cliente"),
    'tenure_first_year':   (1.1970, "Primer año (3 a 12 meses)"),
    'tenure_first_3_months': (1.1679, "Primeros 3 meses"),
}

# ── Bands of the sheet: high over 35%, medium 15% to 35%, low under 15%
HIGH_FROM = 0.35
MEDIUM_FROM = 0.15

# ── Control group of Product: high-band centres whose number ends in 0 or 5 get no actions for 90 days (from the list of
# ── 18/11/2026), to measure if the actions reduce churn. Until CONTROL_UNTIL they never go to our lists.
CONTROL_UNTIL = date(2027, 2, 15)

# ── Markets by country_code. Product's sheet has no explicit list: Brazil / Latin America / rest of Europe / other countries,
# ── deduced from their lists (US is "other"). French overseas territories go with Europe (France for language and contract).
LATAM = {'MX', 'AR', 'CO', 'CL', 'PE', 'EC', 'UY', 'PY', 'BO', 'VE', 'PR', 'DO', 'CR', 'PA', 'GT', 'HN', 'SV', 'NI'}
EUROPE = {'PT', 'FR', 'IT', 'DE', 'CH', 'GB', 'BE', 'NL', 'LU', 'AT', 'IE', 'AD', 'GI', 'NO', 'SE', 'FI', 'PL', 'HU', 'RO',
          'RS', 'UA', 'XK', 'RU', 'DK', 'CZ', 'SK', 'SI', 'HR', 'GR', 'BG', 'LT', 'LV', 'EE', 'MT', 'CY', 'MC', 'SM', 'LI', 'IS',
          'GP', 'GF', 'RE', 'NC', 'PF', 'MQ', 'YT'}

# ── Centre types (Intercom/Amplitude 'type') → trait. senior_living_facility is the reference. An unknown type counts as no type.
TYPES = {
    'senior_living_facility': None,
    'day_center': 'type_day_center',
    'association': 'type_association',
    'foundation': 'type_foundation',
    'hospital': 'type_hospital',
    'rehabilitation_center': 'type_rehabilitation',
    'office': 'type_office', 'e_consultation': 'type_office', 'home_visits': 'type_office',
    'multidisciplinary_center': 'type_multidisciplinary',
    'university': 'type_education', 'school': 'type_education', 'research_institution': 'type_education',
}


def market_of(country_code):
    cc = (country_code or '').upper()
    if cc in ('', 'ES'):
        return 'spain'
    if cc == 'BR':
        return 'brazil'
    if cc in LATAM:
        return 'latam'
    if cc in EUROPE:
        return 'europe'
    return 'other'


def months_as_customer(first_date, today):
    """Months since the first subscription, as the sheet counts them: days / average month, rounded."""
    if not first_date:
        return None
    d = first_date.date() if isinstance(first_date, datetime) else first_date
    return round((today - d).days / 30.4375)


def via_of(profile):
    if (profile.get('subscription_kind') or '').lower() != 'stripe':
        return 'manual'
    interval = (profile.get('subscription_interval') or '').lower()
    if interval.startswith('year'):
        return 'stripe_annual'
    if interval.startswith('month'):
        return 'stripe_monthly'
    return 'manual'


def traits_of(profile, today):
    """The traits of the profile that have a coefficient (the reference ones add nothing)."""
    traits = []
    via = via_of(profile)
    if via == 'stripe_annual':
        traits.append('via_stripe_annual')
    elif via == 'stripe_monthly':
        traits.append('via_stripe_monthly')

    market = market_of(profile.get('country_code'))
    if market != 'spain':
        traits.append(f'market_{market}')

    if not profile.get('parent_id'):
        traits.append('org_independent')

    employees = profile.get('num_employees')
    if employees is not None:
        if employees <= 1:
            traits.append('prof_one')
        elif employees > 10:
            traits.append('prof_more_than_10')

    center_type = (profile.get('center_type') or '').lower()
    if not center_type:
        traits.append('type_none')
    else:
        trait = TYPES.get(center_type, 'type_none')
        if trait:
            traits.append(trait)

    months = months_as_customer(profile.get('first_subscription_created_at'), today)
    if months is not None:
        if months < 3:
            traits.append('tenure_first_3_months')
        elif months <= 12:
            traits.append('tenure_first_year')
        elif months <= 36:
            traits.append('tenure_1_3_years')
    return traits


def band_of(prob):
    if prob > HIGH_FROM:
        return 'alto'
    if prob >= MEDIUM_FROM:
        return 'medio'
    return 'bajo'


def profile_risk(profile, today=None):
    """{prob, band, factor1, factor2, months, via, market}: factors are the two traits that raise the risk most (weight > 1)."""
    today = today or date.today()
    traits = traits_of(profile, today)
    logit = INTERCEPT + sum(COEFFICIENTS[t][0] for t in traits)
    prob = 1 / (1 + math.exp(-logit))
    raising = sorted((t for t in traits if COEFFICIENTS[t][0] > 0), key=lambda t: COEFFICIENTS[t][0], reverse=True)
    factors = [COEFFICIENTS[t][1] for t in raising[:2]]
    return {
        'prob': round(prob, 6),
        'band': band_of(prob),
        'factor1': factors[0] if factors else "Sin factores de riesgo",
        'factor2': factors[1] if len(factors) > 1 else None,
        'months': months_as_customer(profile.get('first_subscription_created_at'), today),
        'via': via_of(profile),
        'market': market_of(profile.get('country_code')),
    }


def is_control(center_id, band, today=None):
    today = today or date.today()
    return band == 'alto' and today < CONTROL_UNTIL and str(center_id)[-1:] in ('0', '5')
