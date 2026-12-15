# ────── Health score: manual run (the 06:00 job does the same after loading daily_stats) ─────────────────────────────────────────
# ── daily_events.py only syncs HubSpot when it has new Amplitude days to process. This computes the health score with the last day
# ── of daily_stats as reference and, without --dry-run, sends it with sync_hubspot_metrics (health_score, health_score_reasons,
# ── pending_feature, latest_requested_feature), exactly as the job does.
# ── --dry-run: writes nothing; prints how many centres per type, the score distribution and a sample of reasons.
# ── Run (container): python3 -u scripts/health_score/sync_hubspot.py [--dry-run]
# ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import sys
import argparse
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'amplitude'))
import psycopg2  # noqa: E402
from psycopg2.extras import RealDictCursor  # noqa: E402
import daily_events  # noqa: E402  (loads the env; its main only runs as a script)
from health_score.model import compute_health_scores, MODEL_VERSION  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description='Health score: cálculo y envío a HubSpot a mano')
    ap.add_argument('--dry-run', action='store_true', help='no envía nada: solo imprime el resumen')
    args = ap.parse_args()

    conn = psycopg2.connect(
        host=daily_events.os.getenv('DB_HOST'), database=daily_events.os.getenv('DB_NAME'),
        user=daily_events.os.getenv('DB_USER'), password=daily_events.os.getenv('DB_PASSWORD'),
        port=daily_events.os.getenv('DB_PORT')
    )
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT MAX(stat_date) FROM analytics.daily_stats")
            ref_date = cur.fetchone()[0]
        print(f"Health score {MODEL_VERSION} | referencia = {ref_date} (último día de daily_stats)", flush=True)

        if not args.dry_run:
            with conn.cursor() as cur:
                daily_events.sync_hubspot_metrics(cur, ref_date.strftime("%Y%m%dT00"))
            return

        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            result, summary = compute_health_scores(cur, ref_date)
        print(f"Centros: anual={summary['anual']} | mensual={summary['mensual']} | trial (se vacía)={summary['trial']}")
        scores = [v['score'] for v in result.values() if v['score'] is not None]
        print("\nDistribución del score (tramos de 10):")
        for bucket, n in sorted(Counter(min(90, s // 10 * 10) for s in scores).items()):
            print(f"   {bucket:>3}-{bucket + 9 if bucket < 90 else 100:<3} {n:>6}")
        print("\nMotivo principal más frecuente:")
        first = Counter((v['reasons'] or '').split(' · ')[0] for v in result.values() if v['reasons'])
        for reason, n in first.most_common(10):
            print(f"   {n:>6}  {reason}")
        print("\nEjemplos (centro, score, motivos):")
        shown = set()
        for c, v in sorted(result.items(), key=lambda kv: (kv[1]['score'] is None, kv[1]['score'] or 0)):
            if v['score'] is None or v['reasons'] in shown:
                continue
            shown.add(v['reasons'])
            print(f"   {c:>8} {v['score']:>4}  {v['reasons']}")
            if len(shown) >= 15:
                break
    finally:
        conn.close()


if __name__ == '__main__':
    main()
