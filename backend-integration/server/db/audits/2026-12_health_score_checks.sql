-- ────── Health score: is there enough data to build it, and which signals predict a lost customer? (read-only) ──────────────────
-- ── Nothing is written in the database: the two helper tables are TEMP (they only live in this psql session and vanish at the end).
-- ── Run: psql -U michael -d michael_db -f backend-integration/server/db/audits/2026-12_health_score_checks.sql
-- ── 1. How far back daily_stats goes: the backtest needs 60 days of usage before each moment.
-- ── 2. Outcomes we can learn from (sample size):
-- ──    a. Invoices (Zoho, NeuronUP plans: platform / legacy_licence): every paid period that ended at least 60 days ago with 60
-- ──       days of usage history before the moment. Lost = no later paid period. Moment = 30 days before the end (when CS would
-- ──       call). By period length (annual / monthly / other).
-- ──    b. Stripe: subscriptions canceled after paying (not trial_canceled / incomplete_expired), by interval. Counted only: without
-- ──       renewal dates, there is no comparable "stayed" moment for them in this backtest.
-- ── 3. Signal of each candidate component on the invoice moments: % lost per bucket, against the base rate (first row).
-- ──    Usage in the 60 days before the moment: days with login, trend (last 30 vs previous 30), how many parts of the product it
-- ──    uses (activities, sessions, tests, reports), active therapists vs team size (current num_employees), and the CURRENT
-- ──    health_score / churn_risk formula (daily_events.py) recomputed at the moment: does it predict anything?
-- ── Read it as: a bucket far above the base rate = warning signal; few moments (< 30) in a bucket = not conclusive.
-- ── The profile risk model (retention/risk_model.py) is not here: it lives in Python (retention_detector.py --dry-run).
-- ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
\pset pager off

\echo '── 1. daily_stats history'
SELECT MIN(stat_date) AS first_day, MAX(stat_date) AS last_day,
       COUNT(DISTINCT date_trunc('month', stat_date)) AS months,
       COUNT(DISTINCT center_id) AS centres
FROM analytics.daily_stats;

-- ── Moments with a known outcome (invoices), one row per centre and paid period
CREATE TEMP TABLE hs_moments AS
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
  SELECT v.nup_center_id, a.service_end, MIN(a.service_start) AS service_start
  FROM valid v
  JOIN billing.invoice_items a ON a.invoice_number = v.invoice_number
  JOIN billing.products p USING (zoho_item_id)
  WHERE a.hubspot_deleted_at IS NULL AND a.product_kind = 'Recurrente' AND a.service_end IS NOT NULL
    AND p.family IN ('platform', 'legacy_licence')
    AND a.service_end <= v.invoice_date + INTERVAL '3 years'
    AND NOT EXISTS (SELECT 1 FROM refunded_lines r WHERE r.invoice_line_item_id = a.zoho_line_item_id)
  GROUP BY 1, 2
),
history AS (SELECT MIN(stat_date) AS first_day FROM analytics.daily_stats)
SELECT p.nup_center_id,
       p.service_end,
       (p.service_end - 30) AS moment,
       CASE WHEN p.service_start IS NULL THEN 'sin fecha de inicio'
            WHEN p.service_end - p.service_start >= 300 THEN 'anual'
            WHEN p.service_end - p.service_start <= 45 THEN 'mensual'
            ELSE 'otro' END AS period,
       NOT EXISTS (SELECT 1 FROM periods q WHERE q.nup_center_id = p.nup_center_id AND q.service_end > p.service_end + 15) AS lost
FROM periods p, history h
WHERE p.service_end - 90 >= h.first_day           -- 60 days of usage before the moment
  AND p.service_end <= CURRENT_DATE - 60;         -- time enough to have renewed

\echo '── 2a. Invoices: moments with a known outcome, by period length'
SELECT period, COUNT(*) AS moments, COUNT(DISTINCT nup_center_id) AS centres,
       COUNT(*) FILTER (WHERE lost) AS lost,
       ROUND(100.0 * COUNT(*) FILTER (WHERE lost) / NULLIF(COUNT(*), 0), 1) AS pct_lost,
       MIN(service_end) AS from_end, MAX(service_end) AS to_end
FROM hs_moments
GROUP BY ROLLUP (period) ORDER BY period NULLS LAST;

\echo '── 2b. Stripe: canceled after paying with 60 days of usage history before, and alive now, by interval'
WITH history AS (SELECT MIN(stat_date) AS first_day FROM analytics.daily_stats),
intervals AS (
  SELECT subscription_id, MAX(billing_interval) AS billing_interval FROM core.subscription_items GROUP BY 1
)
SELECT COALESCE(i.billing_interval, 'sin item') AS billing_interval,
       COUNT(*) FILTER (WHERE s.current_state = 'canceled' AND s.cancelation_date::date >= h.first_day + 60
                          AND s.cancelation_date::date <= CURRENT_DATE) AS canceled_in_history,
       COUNT(*) FILTER (WHERE s.current_state IN ('active', 'past_due')) AS alive_now
FROM core.subscriptions s
CROSS JOIN history h
LEFT JOIN intervals i USING (subscription_id)
WHERE s.source = 'stripe'
GROUP BY ROLLUP (1) ORDER BY 1 NULLS LAST;

-- ── Usage of each moment in the 60 days before it
CREATE TEMP TABLE hs_features AS
SELECT m.nup_center_id, m.moment, m.lost,
       COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date >= m.moment - 30) AS days_30,
       COUNT(*) FILTER (WHERE d.total_logins > 0 AND d.stat_date < m.moment - 30) AS days_prev_30,
       COUNT(*) FILTER (WHERE d.total_logins > 0) AS days_60,
       COALESCE(SUM(d.activities_started + d.exercises_downloaded + d.materials_downloaded), 0) AS activities,
       COALESCE(SUM(d.sessions_started), 0) AS sessions,
       COALESCE(SUM(d.tests_started), 0) AS tests,
       COALESCE(SUM(d.reports_created), 0) AS reports,
       COALESCE(SUM(d.sessions_started) FILTER (WHERE d.stat_date >= m.moment - 30), 0) AS sessions_started_30,
       COALESCE(SUM(d.sessions_finished) FILTER (WHERE d.stat_date >= m.moment - 30), 0) AS sessions_finished_30,
       MAX(d.stat_date) FILTER (WHERE d.total_logins > 0) AS last_login,
       MAX(d.active_therapists) AS max_therapists,
       MAX(p.num_employees) AS num_employees
FROM hs_moments m
LEFT JOIN analytics.daily_stats d
  ON d.center_id = m.nup_center_id AND d.stat_date >= m.moment - 60 AND d.stat_date < m.moment
LEFT JOIN analytics.center_profile p ON p.center_id = m.nup_center_id
GROUP BY m.nup_center_id, m.moment, m.service_end, m.lost;

\echo '── 3. Signal of each component: % lost per bucket (invoice moments). First row = base rate'
WITH f AS (
  SELECT *,
         -- current formula of daily_events.py, recomputed at the moment
         ROUND(LEAST(50, days_30 / 10.0 * 50)
               + CASE WHEN sessions_started_30 > 0
                      THEN LEAST(50, (sessions_finished_30::numeric / sessions_started_30) / 0.8 * 50) ELSE 0 END) AS old_score
  FROM hs_features
),
b AS (
  SELECT lost, '0 base' AS dimension, 'todas' AS bucket FROM f
  UNION ALL
  SELECT lost, '1 días con login (60 d)',
         CASE WHEN days_60 = 0 THEN 'a 0' WHEN days_60 <= 5 THEN 'b 1-5' WHEN days_60 <= 15 THEN 'c 6-15'
              WHEN days_60 <= 30 THEN 'd 16-30' ELSE 'e más de 30' END FROM f
  UNION ALL
  SELECT lost, '2 tendencia (30 d vs 30 anteriores)',
         CASE WHEN days_30 = 0 AND days_prev_30 = 0 THEN 'a sin uso'
              WHEN days_prev_30 = 0 THEN 'b empieza'
              WHEN days_30 <= days_prev_30 * 0.5 THEN 'c cae a la mitad o menos'
              WHEN days_30 >= days_prev_30 * 1.5 THEN 'e sube'
              ELSE 'd estable' END FROM f
  UNION ALL
  SELECT lost, '3 partes del producto que usa',
         ((activities > 0)::int + (sessions > 0)::int + (tests > 0)::int + (reports > 0)::int)::text || ' de 4' FROM f
  UNION ALL
  SELECT lost, '4 terapeutas activos / equipo',
         CASE WHEN num_employees IS NULL OR num_employees = 0 THEN 'z sin perfil'
              WHEN COALESCE(max_therapists, 0) = 0 THEN 'a ninguno'
              WHEN max_therapists::numeric / num_employees < 0.5 THEN 'b menos de la mitad'
              ELSE 'c la mitad o más' END FROM f
  UNION ALL
  SELECT lost, '5 health_score actual (recalculado)',
         CASE WHEN old_score < 30 THEN 'a menos de 30' WHEN old_score < 60 THEN 'b 30-59' ELSE 'c 60 o más' END FROM f
  UNION ALL
  SELECT lost, '6 churn_risk actual (recalculado)',
         CASE WHEN days_30 < 5 THEN 'bajo (menos de 5 días: "sin hábito")'
              WHEN last_login IS NULL OR moment - last_login >= 14 OR old_score < 30 THEN 'alto'
              WHEN old_score < 40 OR (sessions_started_30 > 5 AND sessions_finished_30 = 0) THEN 'medio'
              ELSE 'bajo (con hábito)' END FROM f
)
SELECT dimension, bucket, COUNT(*) AS moments, COUNT(*) FILTER (WHERE lost) AS lost,
       ROUND(100.0 * COUNT(*) FILTER (WHERE lost) / NULLIF(COUNT(*), 0), 1) AS pct_lost
FROM b
GROUP BY 1, 2 ORDER BY 1, 2;
