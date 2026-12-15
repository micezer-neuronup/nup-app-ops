# ────── Tests of shared/plans.py (no database) ──────────────────────────────────────────────────────────────────────────────────
# ── Run: python3 shared/test_plans.py (from scripts/opportunities). Prints OK or fails on the first wrong case.
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from shared.plans import describe_plan, recommend_offer, compare_features, PLAN_FEATURES


def plan(features, products=(), catalogue=None):
    return {**describe_plan(set(features), products, catalogue), "mismatch": []}


def check(got, expected, what):
    assert got == expected, f"{what}: {got!r} != {expected!r}"


# ── Every new plan is identified with its product; without it, only the ones with features that legacy never had.
for name, features in PLAN_FEATURES.items():
    check(plan(features, {name})["name"], name, f"plan {name}")
    alone = plan(features)["name"]
    check(alone, name if features & {'activity_basic', 'test_basic', 'employee_4'} else None, f"solo features de {name}")

# ── Ambiguous features: generation from the product, the invoice, or unknown.
check(plan({'activity_all', 'test_all', 'statistic'})["generation"], None, "ambiguo sin producto")
check(plan({'activity_all', 'test_all', 'statistic'}, catalogue='legacy')["label"], "Legacy (Completo)", "ambiguo con factura")
check(plan({'activity_all', 'test_all', 'statistic'}, products={'NeuronUP Professional Pro'})["name"],
      'NeuronUP Professional Pro', "ambiguo con producto")
check(plan({'adults_digital', 'statistic'})["label"], "Legacy (Rehab)", "legacy digital")
check(plan({'activity_all', 'investigacion_demo'}, catalogue='legacy')["features"], ['activity_all'], "features a medida fuera")
check(plan(set())["label"], "Sin plan", "sin features")

# ── Offers on new plans.
rb = plan({'activity_basic'})
check(recommend_offer(rb, 1, uses_tests=True)[0], 'NeuronUP Basic', "Rehab Basic que usa tests")
check(recommend_offer(rb, 1)[0], None, "Rehab Basic sin señales")
check(recommend_offer(rb, 1, high_use=True)[0], 'NeuronUP Rehab Professional Pro', "Rehab Basic con uso muy alto")
check(recommend_offer(rb, 3, high_use=True)[0], 'NeuronUP Rehab Pro', "Rehab Basic, uso muy alto y equipo")
check(recommend_offer(rb, 3)[0], None, "Basic con equipo pero sin uso alto")
rpp = plan(PLAN_FEATURES['NeuronUP Rehab Professional Pro'], {'NeuronUP Rehab Professional Pro'})
check(recommend_offer(rpp, 1, uses_tests=True)[0], 'NeuronUP Professional Pro', "Rehab Professional Pro que usa tests")
check(recommend_offer(rpp, 2)[0], 'NeuronUP Rehab Pro', "Rehab Professional Pro con 2 profesionales")
check(recommend_offer(rpp, None)[0], None, "Rehab Professional Pro sin equipo conocido")
ap = plan(PLAN_FEATURES['NeuronUP Assessment Pro'])
check(recommend_offer(ap, 3, uses_activities=True)[0], 'NeuronUP Pro', "Assessment Pro que usa actividades")
check(recommend_offer(ap, 1, uses_activities=True)[0], 'NeuronUP Pro', "nunca se baja de nivel")
pro = plan(PLAN_FEATURES['NeuronUP Pro'])
check(recommend_offer(pro, 6)[0], 'NeuronUP Enterprise', "Pro con 6 profesionales")
check(recommend_offer(pro, 4, uses_tests=True, uses_activities=True)[0], None, "Pro que ya lo tiene todo")

# ── Offers on legacy plans: always a new plan, tier from the team.
legacy_rehab = plan({'activity_all', 'statistic'}, catalogue='legacy')
check(recommend_offer(legacy_rehab, 1)[0], 'NeuronUP Rehab Professional Pro', "legacy rehab, 1 profesional")
check(recommend_offer(legacy_rehab, 3, uses_tests=True)[0], 'NeuronUP Pro', "legacy rehab que usa tests, equipo")
check(recommend_offer(legacy_rehab, None)[0], None, "legacy sin equipo conocido")
check(recommend_offer(plan({'activity_all', 'extra_employee'}), None)[0], 'NeuronUP Rehab Pro', "legacy con extra_employee")
check(recommend_offer(plan({'activity_all', 'extra_employee'}), 1)[0], 'NeuronUP Rehab Pro', "legacy con extra_employee y 1 profesional: nunca menos de lo que tiene")
check(recommend_offer(plan({'activity_all', 'employee_4'}, catalogue='legacy'), 6)[0], 'NeuronUP Enterprise', "legacy con varios profesionales y equipo grande")
unknown_rehab = plan({'activity_all', 'statistic'})
check(recommend_offer(unknown_rehab, 1, uses_tests=True)[0], 'NeuronUP Professional Pro', "sin identificar, usa tests, 1 prof.")
check(recommend_offer(unknown_rehab, 1)[0], None, "sin identificar, 1 profesional: puede que ya lo tenga")
check(recommend_offer(unknown_rehab, 3)[0], 'NeuronUP Rehab Pro', "sin identificar, equipo")
check(recommend_offer(unknown_rehab, None, uses_tests=True)[0], None, "sin identificar, equipo desconocido")

# ── Expected features against the real ones.
check(compare_features({'NeuronUP Rehab Basic'}, {'activity_basic'}), None, "coinciden")
check(compare_features({'Adults + Kids', 'All Tests'}, {'activity_all'})["missing"], ['test_all'], "falta test_all")
check(compare_features({'Basic Plan'}, {'activity_all'}), None, "producto desconocido: no se compara")
check(compare_features({'Statistics', 'Onboarding'}, {'statistic', 'investigacion_demo'}), None, "pagos únicos y a medida")

print("OK")
