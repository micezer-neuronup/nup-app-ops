-- ────── analytics.center_profile: profile of each centre from Amplitude (group properties) ──────────────────────────────────────
-- ── Runs BEFORE rebuilding the server (new table; the new code fills it).
-- ── Every Amplitude event carries the properties of its centre (event.group_properties.center_id.<id>). The daily job
-- ──   (scripts/amplitude/daily_events.py) keeps the latest snapshot of each centre seen that day; scripts/amplitude/profile_backfill.py
-- ──   does the first load (centres that don't connect often only appear in older days).
-- ── Used by the Retention module (scripts/opportunities/retention/): profile churn risk (model V1 of Product), professionals,
-- ──   organisation (parent_id) and the renewal date Amplitude knows. Fresher than the same properties in HubSpot.
-- ── Only the fields we use: no identifying data (cif, name, commercial_name, address, city, postal_code). 'undefined' is NULL.
-- ── seen_at: event_time of the event the snapshot comes from (a later run never overwrites with an older snapshot).
-- ── The list of centres still comes from HubSpot (core.centers); this table only adds data to them.
-- ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS analytics.center_profile (
  center_id                       varchar(50) PRIMARY KEY,
  num_employees                   integer,
  num_patients                    integer,
  parent_id                       text,
  center_type                     text,
  country_code                    text,
  company_specialty               text,
  has_extra_professionals         integer,
  subscription_kind               text,
  subscription_interval           text,
  subscription_status             text,
  subscription_features           text,
  subscription_current_period_end timestamp,
  subscription_canceled_at        timestamp,
  first_subscription_created_at   timestamp,
  last_company_login              timestamp,
  seen_at                         timestamp NOT NULL,
  updated_at                      timestamptz DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_center_profile_parent ON analytics.center_profile (parent_id);

COMMIT;
