# ────── Tests of retention/risk_model.py against Product's sheet (calculated on 18/11/2026) ──────────────────────────────────────
# ── Centres of the tabs "Centros en riesgo" and "Por dónde empezar": the model has to give their probability and factors.
# ── Run: cd backend-integration/scripts/opportunities && ../venv/bin/python retention/test_risk_model.py   (or pytest)
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import sys
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from retention.risk_model import profile_risk, is_control, market_of

TODAY = date(2026, 11, 18)

# (centre, profile, expected prob %, band, factor 1, factor 2)
CASES = [
    ('171204', dict(subscription_kind='stripe', subscription_interval='month_1', country_code='PR', num_employees=1,
                    center_type='school', first_subscription_created_at=datetime(2026, 8, 18, 12, 53)),
     75.3, 'alto', "Primer año (3 a 12 meses)", "Fuera de España (Hispanoamérica)"),
    ('172749', dict(subscription_kind='stripe', subscription_interval='month_1', country_code='MX', num_employees=1,
                    center_type='school', first_subscription_created_at=datetime(2026, 9, 14, 19, 5)),
     74.7, 'alto', "Primeros 3 meses", "Fuera de España (Hispanoamérica)"),
    ('109404', dict(subscription_kind='manual', country_code='PE', num_employees=1,
                    first_subscription_created_at=datetime(2025, 12, 8, 22, 37)),
     59.4, 'alto', "Primer año (3 a 12 meses)", "Fuera de España (Hispanoamérica)"),
    ('98209', dict(subscription_kind='stripe', subscription_interval='month_1', country_code='DE', num_employees=1,
                   center_type='school', first_subscription_created_at=datetime(2024, 7, 26, 16, 45)),
     57.8, 'alto', "Fuera de España (resto de Europa)", "Independiente, sin organización"),
    ('151826', dict(subscription_kind='stripe', subscription_interval='month_1', country_code='MX', num_employees=1,
                    center_type='school', first_subscription_created_at=datetime(2025, 10, 31, 0, 8)),
     59.7, 'alto', "Fuera de España (Hispanoamérica)", "Independiente, sin organización"),
    ('153149', dict(subscription_kind='manual', country_code='BR', num_employees=1,
                    first_subscription_created_at=datetime(2025, 12, 1)),
     51.4, 'alto', "Primer año (3 a 12 meses)", "Independiente, sin organización"),
    ('169458', dict(subscription_kind='stripe', subscription_interval='month_1', country_code='US', num_employees=1,
                    center_type='day_center', first_subscription_created_at=datetime(2026, 7, 16, 11, 11)),
     66.5, 'alto', "Primer año (3 a 12 meses)", "Independiente, sin organización"),
    ('153194', dict(subscription_kind='manual', country_code='ES', num_employees=3,
                    first_subscription_created_at=datetime(2026, 1, 1)),
     18.9, 'medio', "Primer año (3 a 12 meses)", "Independiente, sin organización"),
]


def test_sheet_centres():
    for center, profile, prob, band, f1, f2 in CASES:
        r = profile_risk(profile, TODAY)
        assert round(r['prob'] * 100, 1) == prob, f"{center}: {r['prob'] * 100:.1f}% != {prob}%"
        assert r['band'] == band, f"{center}: band {r['band']} != {band}"
        assert (r['factor1'], r['factor2']) == (f1, f2), f"{center}: factors {r['factor1']} / {r['factor2']}"


def test_reference_profile():
    r = profile_risk(dict(subscription_kind='manual', country_code='ES', parent_id='36186', num_employees=4,
                          center_type='senior_living_facility', first_subscription_created_at=datetime(2018, 1, 1)), TODAY)
    assert r['factor1'] == "Sin factores de riesgo" and r['band'] == 'bajo'


def test_control_and_markets():
    assert is_control('173250', 'alto', TODAY) and is_control('171870', 'alto', TODAY)
    assert not is_control('171204', 'alto', TODAY) and not is_control('173250', 'medio', TODAY)
    assert not is_control('173250', 'alto', date(2027, 2, 15))
    assert [market_of(c) for c in ('ES', 'BR', 'PR', 'FR', 'US', None)] == ['spain', 'brazil', 'latam', 'europe', 'other', 'spain']


if __name__ == '__main__':
    test_sheet_centres()
    test_reference_profile()
    test_control_and_markets()
    print('OK')
