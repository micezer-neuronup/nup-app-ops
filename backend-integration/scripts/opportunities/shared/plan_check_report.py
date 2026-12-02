# ────── Plan check report (read-only) ───────────────────────────────────────────────────────────────────────────────────────────
# ── For every center with a paid subscription (access levels of shared/plans.py PLAN_LEVELS), prints:
# ──   how many centers have each plan (new plans by name, legacy and not identified by family);
# ──   the Stripe subscriptions whose features in the Ops API don't match the features of their products (PRODUCTOS.md);
# ──   the Stripe products that are not in the catalogue (their features can't be checked).
# ── Manual subscriptions have no product, so they are only counted in the plans.
# ── It never writes anything. Usage: python3 -u plan_check_report.py [--all]   (--all lists every mismatch, not only 50)
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import os
import sys
from collections import Counter
from pathlib import Path
import psycopg2
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from shared.ops_filter import load_center_access, log
from shared.plans import load_center_plans, fetch_products, PRODUCT_FEATURES, NO_FEATURE_PRODUCTS, PLAN_LEVELS

env_path = Path(__file__).resolve().parent.parent.parent.parent / ".env.development"
load_dotenv(dotenv_path=env_path)

LIST_LIMIT = 50


def main():
    conn = psycopg2.connect(host=os.getenv('DB_HOST'), database=os.getenv('DB_NAME'), user=os.getenv('DB_USER'),
                            password=os.getenv('DB_PASSWORD'), port=os.getenv('DB_PORT'))
    cursor = conn.cursor()
    try:
        access = load_center_access(cursor, feature=None)
        paid = [cid for cid, a in access.items() if any(s["level"] in PLAN_LEVELS for s in a["subs"])]
        plans = load_center_plans(cursor, access, paid)

        by_plan = Counter(p["label"] for p in plans.values())
        log(f"Centros con suscripción de pago: {len(paid)}")
        log("Planes:")
        for label, n in by_plan.most_common():
            log(f"  {n:6}  {label}")

        stripe_ids = {s["stripe_id"] for cid in paid for s in access[cid]["subs"]
                      if s["level"] in PLAN_LEVELS and s["stripe_id"]}
        products = fetch_products(cursor, stripe_ids)
        unknown = Counter(p for names in products.values() for p in names
                          if p not in PRODUCT_FEATURES and p not in NO_FEATURE_PRODUCTS)
        mismatches = [(cid, m) for cid, p in plans.items() for m in p["mismatch"]]

        log(f"Suscripciones de Stripe de pago: {len(stripe_ids)} | con productos en nuestra BD: {len(products)} | "
            f"features que no coinciden: {len(mismatches)}")
        if unknown:
            log(f"Productos fuera del catálogo (no se comprueban): {dict(unknown)}")

        by_diff = Counter((tuple(m["missing"]), tuple(m["extra"])) for _, m in mismatches)
        log("Diferencias más comunes (faltan | sobran):")
        for (missing, extra), n in by_diff.most_common(15):
            log(f"  {n:5}  faltan {', '.join(missing) or '-'} | sobran {', '.join(extra) or '-'}")

        shown = mismatches if "--all" in sys.argv else mismatches[:LIST_LIMIT]
        log(f"Detalle ({len(shown)} de {len(mismatches)}):")
        for cid, m in shown:
            log(f"  centro {cid} | {m['subscription']} | {' + '.join(m['products'])} | "
                f"faltan {', '.join(m['missing']) or '-'} | sobran {', '.join(m['extra']) or '-'}")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
