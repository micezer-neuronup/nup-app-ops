-- ────── opportunities.assignments: opportunities handed to CS as HubSpot tasks ──────────────────────────────────────────────────────
-- ── Runs BEFORE rebuilding the server (new table; the new code fills it).
-- ── services/opportunityAssignment.js picks each week the best churn (Retention renewal) and upsell opportunities, assigns
-- ──   each to a CS owner (live list from HubSpot, checked against CS_OWNERS) and creates a HubSpot task on the company.
-- ── One row per assigned opportunity. What happened next, from three sources (from most to least dependent on CS):
-- ──   outcome: what CS picked on the card (positive / negative / no_answer), with who and when.
-- ──   task_status / task_completed_at: the HubSpot task, read back by the sync.
-- ──   activity_at / last_activity_at and calls, emails, meetings, notes: calls, emails, meetings and notes logged by a person on the company
-- ──     after the assignment (first, last and how many; read by the sync while the assignment is open).
-- ──   The result itself (renewal invoiced, plan changed) is the opportunity status: closed_at / close_reason when it leaves pending.
-- ── hubspot_lead_id: lead created when CS picks "Hay interés" on an upsell; always with owner (hubspot_owner_id and
-- ──   sdr_who_manages), otherwise the stock control app would hand it to an SDR.
-- ── commercial_opportunity.upsell_object / upsell_owner_id / upsell_owner_name are also set ('Task'), so the dashboard shows it
-- ──   as assigned (Gestionadas), the same as a manual assignment.
-- ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
BEGIN;

CREATE TABLE IF NOT EXISTS opportunities.assignments (
  id                  serial PRIMARY KEY,
  opportunity_id      integer NOT NULL UNIQUE REFERENCES opportunities.commercial_opportunity(id) ON DELETE CASCADE,
  center_id           varchar(50) NOT NULL,
  hubspot_company_id  varchar(50) NOT NULL,
  track               varchar(10) NOT NULL CHECK (track IN ('churn', 'upsell')),
  owner_id            varchar(50) NOT NULL,
  owner_user_id       varchar(50),
  owner_name          text,
  hubspot_task_id     varchar(50),
  task_status         varchar(20),
  task_completed_at   timestamptz,
  activity_at         timestamptz,
  calls               integer NOT NULL DEFAULT 0,
  emails              integer NOT NULL DEFAULT 0,
  meetings            integer NOT NULL DEFAULT 0,
  notes               integer NOT NULL DEFAULT 0,
  last_activity_at    timestamptz,
  outcome             varchar(20) CHECK (outcome IN ('positive', 'negative', 'no_answer')),
  outcome_at          timestamptz,
  outcome_owner_id    varchar(50),
  hubspot_lead_id     varchar(50),
  lead_status         varchar(20),
  closed_at           timestamptz,
  close_reason        text,
  created_at          timestamptz NOT NULL DEFAULT NOW(),
  updated_at          timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_assignments_open ON opportunities.assignments (owner_id, track) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assignments_center ON opportunities.assignments (center_id);
CREATE INDEX IF NOT EXISTS idx_assignments_created ON opportunities.assignments (created_at DESC);

COMMIT;
