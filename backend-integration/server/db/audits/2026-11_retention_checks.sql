-- ────── Retention: checks before trusting the thresholds (read-only) ───────────────────────────────────────────────────────────
-- ── Run after profile_backfill.py and before the first real run of retention_detector.py. Nothing is written.
-- ── Run: psql -U michael -d michael_db -f backend-integration/server/db/audits/2026-11_retention_checks.sql
-- ── 1. How far back daily_stats goes (the backtest of 3 needs ~90 days of usage before each renewal).
-- ── 2. Coverage of analytics.center_profile on the live subscriptions, and how filled each field is.
-- ── 3. Backtest: does the usage before a renewal predict that the centre does not renew? From the invoices: every paid period of
-- ──    a NeuronUP plan (platform / legacy_licence) that ended at least 60 days ago; renewed = a later paid period exists.
-- ──    Usage in the 60 days before the call moment (30 days before the end): no use / activities only / uses sessions / little use.
-- ── 4. Same backtest by team size (num_employees, current value) and by the activities-only rule of the module.
-- ── The counts per tab are in: retention_detector.py --dry-run --calibrate.
-- ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
\pset pager off

\echo '── 1. daily_stats history: centres and rows per month'
SELECT date_trunc('month', stat_date)::date AS month, COUNT(DISTINCT center_id) AS centres, COUNT(*) AS rows,
       SUM(activities_started) AS activities, SUM(sessions_started) AS sessions_started, SUM(total_logins) AS logins
FROM analytics.daily_stats
GROUP BY 1 ORDER BY 1;

\echo '── 2. center_profile on the live subscriptions (by source), and fill rate of each field'
SELECT s.source, COUNT(DISTINCT s.nup_center_id) AS live_centres,
       COUNT(DISTINCT p.center_id) AS with_profile,
       ROUND(100.0 * COUNT(DISTINCT p.center_id) / NULLIF(COUNT(DISTINCT s.nup_center_id), 0), 1) AS pct
FROM core.subscriptions s
LEFT JOIN analytics.center_profile p ON p.center_id = s.nup_center_id
WHERE s.current_state IN ('active', 'past_due', 'trial')
GROUP BY 1 ORDER BY 2 DESC;

SELECT COUNT(*) AS profiles,
       COUNT(num_employees) AS num_employees, COUNT(num_patients) AS num_patients, COUNT(parent_id) AS parent_id,
       COUNT(center_type) AS center_type, COUNT(country_code) AS country_code, COUNT(subscription_interval) AS interval,
       COUNT(first_subscription_created_at) AS first_subscription, COUNT(subscription_current_period_end) AS period_end,
       COUNT(last_company_login) AS last_login, MIN(seen_at)::date AS oldest_seen, MAX(seen_at)::date AS newest_seen
FROM analytics.center_profile;

\echo '── 3. Backtest: renewal rate by usage before the renewal'
WITH credited AS (
  SELECT invoice_number, SUM(amount_eur) AS credited_eur
  FROM billing.credit_notes WHERE status NOT IN ('void', 'draft') AND hubspot_deleted_at IS NULL GROUP BY 1
),
valid AS (
  SELECT i.* FROM billing.invoices i LEFT JOIN credited c USING (invoice_number)
  WHERE i.hubspot_deleted_at IS NULL AND i.status NOT IN ('void', 'cancelled', 'draft') AND i.nup_center_id ~ '^[0-9]+$'
    AND NOT (c.credited_eur IS NOT NULL AND c.credited_eur >= i.amount_eur - 0.01)
),
refunded_lines AS (
  SELECT DISTINCT x.invoice_line_item_id FROM billing.credit_note_items x
  JOIN billing.credit_notes cn USING (credit_note_number)
  WHERE cn.status NOT IN ('void', 'draft') AND x.hubspot_deleted_at IS NULL AND x.invoice_line_item_id IS NOT NULL
),
periods AS (
  SELECT DISTINCT v.nup_center_id, a.service_end
  FROM valid v
  JOIN billing.invoice_items a ON a.invoice_number = v.invoice_number
  JOIN billing.products p USING (zoho_item_id)
  WHERE a.hubspot_deleted_at IS NULL AND a.product_kind = 'Recurrente' AND a.service_end IS NOT NULL
    AND p.family IN ('platform', 'legacy_licence')
    AND a.service_end <= v.invoice_date + INTERVAL '3 years'
    AND NOT EXISTS (SELECT 1 FROM refunded_lines r WHERE r.invoice_line_item_id = a.zoho_line_item_id)
),
history AS (SELECT MIN(stat_date) AS first_day FROM analytics.daily_stats),
-- Periods that ended with 90 days of usage before them and at least 60 days ago (time to renew)
renewals AS (
  SELECT p.nup_center_id, p.service_end,
         EXISTS (SELECT 1 FROM periods q WHERE q.nup_center_id = p.nup_center_id AND q.service_end > p.service_end + 15) AS renewed
  FROM periods p, history h
  WHERE p.service_end >= h.first_day + 90 AND p.service_end <= CURRENT_DATE - 60
),
usage AS (
  SELECT r.nup_center_id, r.service_end, r.renewed,
         COUNT(d.*) FILTER (WHERE d.total_logins > 0) AS login_days,
         COALESCE(SUM(d.activities_started + d.exercises_downloaded + d.materials_downloaded), 0) AS activities,
         COALESCE(SUM(d.sessions_started), 0) AS sessions_started
  FROM renewals r
  LEFT JOIN analytics.daily_stats d
    ON d.center_id = r.nup_center_id AND d.stat_date BETWEEN r.service_end - 90 AND r.service_end - 31
  GROUP BY 1, 2, 3
),
grouped AS (
  SELECT u.*,
         CASE WHEN login_days = 0 THEN '1 sin uso'
              WHEN sessions_started <= 5 AND activities >= 30 THEN '2 solo actividades'
              WHEN sessions_started > 5 THEN '3 usa sesiones'
              ELSE '4 poco uso' END AS usage_group
  FROM usage u
)
SELECT usage_group, COUNT(*) AS renewals_due, COUNT(*) FILTER (WHERE NOT renewed) AS not_renewed,
       ROUND(100.0 * COUNT(*) FILTER (WHERE NOT renewed) / NULLIF(COUNT(*), 0), 1) AS pct_not_renewed,
       MIN(service_end) AS from_end, MAX(service_end) AS to_end
FROM grouped
GROUP BY ROLLUP (usage_group) ORDER BY usage_group NULLS LAST;

\echo '── 4. Same backtest by team size (current num_employees) and usage group'
WITH credited AS (
  SELECT invoice_number, SUM(amount_eur) AS credited_eur
  FROM billing.credit_notes WHERE status NOT IN ('void', 'draft') AND hubspot_deleted_at IS NULL GROUP BY 1
),
valid AS (
  SELECT i.* FROM billing.invoices i LEFT JOIN credited c USING (invoice_number)
  WHERE i.hubspot_deleted_at IS NULL AND i.status NOT IN ('void', 'cancelled', 'draft') AND i.nup_center_id ~ '^[0-9]+$'
    AND NOT (c.credited_eur IS NOT NULL AND c.credited_eur >= i.amount_eur - 0.01)
),
refunded_lines AS (
  SELECT DISTINCT x.invoice_line_item_id FROM billing.credit_note_items x
  JOIN billing.credit_notes cn USING (credit_note_number)
  WHERE cn.status NOT IN ('void', 'draft') AND x.hubspot_deleted_at IS NULL AND x.invoice_line_item_id IS NOT NULL
),
periods AS (
  SELECT DISTINCT v.nup_center_id, a.service_end
  FROM valid v
  JOIN billing.invoice_items a ON a.invoice_number = v.invoice_number
  JOIN billing.products p USING (zoho_item_id)
  WHERE a.hubspot_deleted_at IS NULL AND a.product_kind = 'Recurrente' AND a.service_end IS NOT NULL
    AND p.family IN ('platform', 'legacy_licence')
    AND a.service_end <= v.invoice_date + INTERVAL '3 years'
    AND NOT EXISTS (SELECT 1 FROM refunded_lines r WHERE r.invoice_line_item_id = a.zoho_line_item_id)
),
history AS (SELECT MIN(stat_date) AS first_day FROM analytics.daily_stats),
renewals AS (
  SELECT p.nup_center_id, p.service_end,
         EXISTS (SELECT 1 FROM periods q WHERE q.nup_center_id = p.nup_center_id AND q.service_end > p.service_end + 15) AS renewed
  FROM periods p, history h
  WHERE p.service_end >= h.first_day + 90 AND p.service_end <= CURRENT_DATE - 60
),
usage AS (
  SELECT r.nup_center_id, r.renewed,
         COUNT(d.*) FILTER (WHERE d.total_logins > 0) AS login_days,
         COALESCE(SUM(d.activities_started + d.exercises_downloaded + d.materials_downloaded), 0) AS activities,
         COALESCE(SUM(d.sessions_started), 0) AS sessions_started
  FROM renewals r
  LEFT JOIN analytics.daily_stats d
    ON d.center_id = r.nup_center_id AND d.stat_date BETWEEN r.service_end - 90 AND r.service_end - 31
  GROUP BY r.nup_center_id, r.service_end, r.renewed
)
SELECT CASE WHEN p.num_employees IS NULL THEN 'sin perfil' WHEN p.num_employees <= 1 THEN '1 profesional'
            WHEN p.num_employees <= 10 THEN '2 a 10' ELSE 'más de 10' END AS team,
       CASE WHEN login_days = 0 THEN 'sin uso'
            WHEN sessions_started <= 5 AND activities >= 30 THEN 'solo actividades'
            WHEN sessions_started > 5 THEN 'usa sesiones' ELSE 'poco uso' END AS usage_group,
       COUNT(*) AS renewals_due,
       ROUND(100.0 * COUNT(*) FILTER (WHERE NOT renewed) / NULLIF(COUNT(*), 0), 1) AS pct_not_renewed
FROM usage u
LEFT JOIN analytics.center_profile p ON p.center_id = u.nup_center_id
GROUP BY 1, 2 ORDER BY 1, 2;
