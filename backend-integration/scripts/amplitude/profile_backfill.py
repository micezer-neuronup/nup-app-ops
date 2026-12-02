# ────── Amplitude: first load of analytics.center_profile ──────────────────────────────────────────────────────────────────────────
# ─── The daily job (daily_events.py) keeps the profile of the centres that have events that day. Centres that don't connect often
# ─── only appear in older days, so this goes back day by day (from yesterday) and only collects the centre profiles: it doesn't
# ─── insert events nor touch daily_stats or the fetch bookmark. A day never overwrites a newer snapshot (seen_at).
# ─── It stops before --days when every centre with a live subscription already has a profile.
# ─── Each day is committed on its own: if it fails, run it again (the days already done just find nothing new).
# ─── Run: docker exec -it server-michael python3 -u scripts/amplitude/profile_backfill.py [--days 120]
# ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
import os
import sys
import argparse
from datetime import datetime, timedelta

import psycopg2

from daily_events import collect_center_profile, upsert_center_profiles
from backfill import fetch_stream_events  # with retries (Amplitude cuts big exports)


def missing_live_centers(cursor):
    cursor.execute("""
        SELECT COUNT(DISTINCT s.nup_center_id)
        FROM core.subscriptions s
        LEFT JOIN analytics.center_profile p ON p.center_id = s.nup_center_id
        WHERE s.current_state IN ('active', 'past_due', 'trial') AND p.center_id IS NULL
    """)
    return cursor.fetchone()[0]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--days', type=int, default=120, help='days to go back from yesterday (default 120)')
    args = parser.parse_args()

    conn = psycopg2.connect(
        host=os.getenv('DB_HOST'), database=os.getenv('DB_NAME'),
        user=os.getenv('DB_USER'), password=os.getenv('DB_PASSWORD'),
        port=os.getenv('DB_PORT')
    )
    cursor = conn.cursor()
    today = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    try:
        missing = missing_live_centers(cursor)
        print(f"[INFO] [PROFILE] Live centres without profile at the start: {missing}", flush=True)
        for back in range(1, args.days + 1):
            if missing == 0:
                print("[INFO] [PROFILE] Every live centre has a profile: stopping", flush=True)
                break
            day = today - timedelta(days=back)
            start_str, end_str = day.strftime("%Y%m%dT00"), day.strftime("%Y%m%dT23")
            profiles = {}
            for event in fetch_stream_events(start_str, end_str):
                collect_center_profile(event, profiles)
            changed = upsert_center_profiles(cursor, profiles)
            conn.commit()
            missing = missing_live_centers(cursor)
            print(f"[INFO] [PROFILE] {day.date()} | centres seen={len(profiles)} | written={changed} | live without profile={missing}",
                  flush=True)

        cursor.execute("SELECT COUNT(*), MIN(seen_at)::date, MAX(seen_at)::date FROM analytics.center_profile")
        total, oldest, newest = cursor.fetchone()
        print(f"[INFO] [PROFILE] Done | profiles={total} | seen from {oldest} to {newest} | live without profile={missing}")
    except Exception as e:
        conn.rollback()
        print(f"[ERROR] [PROFILE] {e}")
        sys.exit(1)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
