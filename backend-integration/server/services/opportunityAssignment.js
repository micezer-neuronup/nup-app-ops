const { pool } = require('../db/db');
const { log } = require('../utils/logger');
const { getCsOwners, ownerById, ownerByUserId } = require('./csOwners');
const { caseOf, CASE_LABEL } = require('./hubspotEmbed');

// ────── Opportunities to CS: weekly assignment, HubSpot tasks, outcome and leads ───────────────────────────────────────────────────
// ─── Not every opportunity becomes a task: only the best of two tracks, with a weekly cap per CS owner.
// ───   churn:  Retention · Renewal at risk, priority alta. The ones renewing first go first.
// ───   upsell: Assessment · Ampliar plan (verified customer) and Uso alto (Assessment and Sessions), priority alta and WITH a plan
// ───           to offer (without one CS would call without knowing what to propose). Highest score first.
// ───   Revisar and Adopción never become tasks: they stay on the card.
// ─── Owner: the company owner if they are CS and have room this week; otherwise the CS owner with fewest open assignments.
// ─── One open assignment per centre at a time. Table opportunities.assignments (migration 014).
// ─── Leads: only when CS picks "Hay interés" on an upsell, owned by whoever picked it, in hubspot_owner_id AND sdr_who_manages
// ─── (the stock control app hands out leads with an empty sdr_who_manages). The pipeline is HubSpot's default (not set here).
// ───   If someone later removes hubspot_owner_id, the lead is archived; if only sdr_who_manages is removed, it is set back.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const WEEKLY_CAP = { churn: 5, upsell: 5 };
const UPSELL_CASES = ['assessment_upsell', 'assessment_high_use', 'sessions_high_use'];
const DAY_MS = 24 * 60 * 60 * 1000;

const OUTCOMES = {
  churn: { positive: 'Renovará', negative: 'No quiere renovar', no_answer: 'No contesta' },
  upsell: { positive: 'Hay interés', negative: 'Sin interés', no_answer: 'No contesta' },
};

// ── "Oportunidad CS" properties of the company (created by scripts/hubspotCsOpportunityProperties.js). Our own properties, so CS can
// ── build a company view filtered by owner = me; hubspot_owner_id of the company is never touched. One per company: the latest
// ── assignment of its centre.
const COMPANY_STATUS = [
  ['pending', 'Pendiente de resultado'],
  ['no_answer', 'No contesta'],
  ['positive', 'Positivo (renovará / hay interés)'],
  ['negative', 'Negativo (no renueva / sin interés)'],
  ['closed', 'Cerrada sin resultado'],
];
const COMPANY_PROPERTIES = [
  { name: 'cs_opportunity_owner', label: 'Oportunidad CS: owner', type: 'enumeration', fieldType: 'select',
    externalOptions: true, referencedObjectType: 'OWNER',
    description: 'Persona de CS que tiene la oportunidad del centro (tarea de HubSpot). No es el owner de la empresa' },
  { name: 'cs_opportunity_case', label: 'Oportunidad CS: caso', type: 'string', fieldType: 'text',
    description: 'Caso de la oportunidad repartida a CS (p. ej. Retención · Renovación)' },
  { name: 'cs_opportunity_status', label: 'Oportunidad CS: estado', type: 'enumeration', fieldType: 'select',
    description: 'Resultado que CS marca en la tarjeta Backend Integration, o pendiente',
    options: COMPANY_STATUS.map(([value, label], i) => ({ value, label, displayOrder: i })) },
  { name: 'cs_opportunity_date', label: 'Oportunidad CS: fecha', type: 'date', fieldType: 'date',
    description: 'Día en que se repartió la oportunidad a CS' },
];

// ── HubSpot assoc type ids (HUBSPOT_DEFINED): task -> company, lead -> primary company
const TASK_TO_COMPANY = 192;
const LEAD_TO_PRIMARY_COMPANY = 580;

async function hs(method, path, body) {
  const res = await fetch(`https://api.hubapi.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.HUBSPOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`HubSpot ${method} ${path} ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

// ── Batch read (100 per call). Ids HubSpot doesn't return (deleted / archived) are just missing from the map
async function batchRead(objectType, ids, properties) {
  const out = new Map();
  const unique = [...new Set(ids.filter(Boolean).map(String))];
  for (let i = 0; i < unique.length; i += 100) {
    const data = await hs('POST', `/crm/v3/objects/${objectType}/batch/read`, {
      properties,
      inputs: unique.slice(i, i + 100).map((id) => ({ id })),
    });
    for (const r of data?.results || []) out.set(String(r.id), r.properties || {});
  }
  return out;
}

function details(opp) {
  const td = opp.trigger_details;
  if (typeof td === 'string') {
    try { return JSON.parse(td); } catch { return {}; }
  }
  return td || {};
}

function trackOf(opp) {
  const key = caseOf(opp);
  const td = details(opp);
  if (td.priority !== 'alta') return null;
  if (key === 'retention_renewal') return 'churn';
  if (!td.offer || !UPSELL_CASES.includes(key)) return null;
  if (key === 'assessment_upsell' && td.access !== 'verified') return null;
  return 'upsell';
}

// ── Due date: churn a week before renewal (between tomorrow and a week from now); upsell a week from now. 08:00 UTC
function dueDate(opp, track, now = new Date()) {
  const day = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8));
  const tomorrow = day(new Date(now.getTime() + DAY_MS));
  const inAWeek = day(new Date(now.getTime() + 7 * DAY_MS));
  if (track !== 'churn') return inAWeek;
  const renewal = details(opp).renewal_date ? new Date(details(opp).renewal_date) : null;
  if (!renewal || Number.isNaN(renewal.getTime())) return inAWeek;
  const target = day(new Date(renewal.getTime() - 7 * DAY_MS));
  return new Date(Math.min(Math.max(target.getTime(), tomorrow.getTime()), inAWeek.getTime()));
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Task body (HTML): why, what we suggest (the brief and the plan, if any) as a suggestion, and that the case has to be
// ── reviewed in the panel BEFORE calling: the data can miss things, nobody should call and offer without looking first
function taskBody(opp) {
  const td = details(opp);
  const parts = [];
  if (td.track_reason) parts.push(`<p><strong>Por qué aparece:</strong> ${esc(td.track_reason)}</p>`);
  const brief = opp.ai_brief && typeof opp.ai_brief.summary === 'string' ? opp.ai_brief : null;
  if (brief || td.offer) {
    parts.push('<p><strong>Lo que recomendamos</strong> (es una sugerencia a partir de los datos, no tiene por qué ser la mejor opción):</p>');
    if (brief) {
      parts.push(`<p>${esc(brief.summary)}</p>`);
      if (Array.isArray(brief.points) && brief.points.length) {
        parts.push(`<ul>${brief.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`);
      }
    }
    if (td.offer) parts.push(`<p><strong>Plan que sugerimos:</strong> ${esc(td.offer)}</p>`);
  }
  parts.push('<p><strong>Antes de llamar, revisa bien el caso</strong> en la pestaña "Backend Integration" de la empresa: '
           + '"Ver oportunidad" (uso de los últimos meses y por qué aparece) y "Abrir dashboard" (suscripción, facturas y si paga). '
           + 'No ofrezcas nada sin haberlo revisado.</p>');
  parts.push('<p>Después de hablar con el centro, marca el resultado con los botones de esa pestaña. '
           + 'Solo si has contactado de verdad.</p>');
  return parts.join('');
}

// ────── Candidates ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function loadCandidates() {
  const { rows } = await pool.query(`
    SELECT o.id, o.center_id, o.product, o.opportunity_kind, o.score, o.trigger_details, o.ai_brief,
           c.hubspot_company_id, COALESCE(c.name, c.commercial_name) AS center_name
      FROM opportunities.commercial_opportunity o
      JOIN core.centers c ON c.nup_center_id = o.center_id
     WHERE o.status = 'pending'
       AND o.upsell_object IS NULL
       AND c.hubspot_company_id IS NOT NULL
       AND o.trigger_details->>'priority' = 'alta'
       AND NOT EXISTS (SELECT 1 FROM opportunities.assignments a WHERE a.opportunity_id = o.id)
       AND NOT EXISTS (SELECT 1 FROM opportunities.assignments a WHERE a.center_id = o.center_id AND a.closed_at IS NULL)`);

  const byTrack = { churn: [], upsell: [] };
  for (const r of rows) {
    const track = trackOf(r);
    if (track) byTrack[track].push({ ...r, track });
  }
  const renewalTime = (o) => {
    const t = Date.parse(details(o).renewal_date);
    return Number.isNaN(t) ? Infinity : t;
  };
  byTrack.churn.sort((a, b) => renewalTime(a) - renewalTime(b) || b.score - a.score);
  byTrack.upsell.sort((a, b) => b.score - a.score);
  return byTrack;
}

async function ownerLoad() {
  const { rows } = await pool.query(`
    SELECT owner_id, track,
           count(*) FILTER (WHERE created_at > NOW() - INTERVAL '7 days') AS week,
           count(*) FILTER (WHERE closed_at IS NULL) AS open
      FROM opportunities.assignments GROUP BY owner_id, track`);
  const load = {};
  for (const r of rows) {
    load[r.owner_id] ??= { churn: { week: 0, open: 0 }, upsell: { week: 0, open: 0 } };
    load[r.owner_id][r.track] = { week: Number(r.week), open: Number(r.open) };
  }
  return load;
}

// ────── Weekly run ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function runAssignment({ dryRun = false } = {}) {
  const cs = await getCsOwners({ fresh: true });
  if (!cs.length) {
    log('WARN', 'ASSIGN', 'No active CS owners: nothing assigned');
    return { assigned: [], skipped: 0 };
  }
  const candidates = await loadCandidates();
  const load = await ownerLoad();
  for (const o of cs) load[o.ownerId] ??= { churn: { week: 0, open: 0 }, upsell: { week: 0, open: 0 } };

  const all = [...candidates.churn, ...candidates.upsell];
  const companies = await batchRead('companies', all.map((c) => c.hubspot_company_id), ['hubspot_owner_id']);
  const csById = new Map(cs.map((o) => [o.ownerId, o]));
  const openTotal = (id) => load[id].churn.open + load[id].upsell.open;

  const assigned = [];
  const usedCentres = new Set();
  let skipped = 0;
  // ── Churn first: it has a deadline
  for (const track of ['churn', 'upsell']) {
    for (const opp of candidates[track]) {
      if (usedCentres.has(opp.center_id)) continue;
      if (!companies.has(String(opp.hubspot_company_id))) {
        skipped += 1;
        log('WARN', 'ASSIGN', 'Company not in HubSpot, skipped', { id: opp.id, company: opp.hubspot_company_id });
        continue;
      }
      const hasRoom = (o) => load[o.ownerId][track].week < WEEKLY_CAP[track];
      const companyOwner = csById.get(String(companies.get(String(opp.hubspot_company_id)).hubspot_owner_id || ''));
      const owner = (companyOwner && hasRoom(companyOwner) && companyOwner)
        || cs.filter(hasRoom).sort((a, b) => openTotal(a.ownerId) - openTotal(b.ownerId))[0];
      if (!owner) break; // every CS owner is full for this track this week

      const due = dueDate(opp, track);
      const item = { opp, track, owner, due, byCompanyOwner: owner === companyOwner };
      if (!dryRun) {
        try {
          await assignOne(item);
        } catch (err) {
          skipped += 1;
          log('ERROR', 'ASSIGN', `Assignment failed: ${err.message}`, { id: opp.id });
          continue;
        }
      }
      load[owner.ownerId][track].week += 1;
      load[owner.ownerId][track].open += 1;
      usedCentres.add(opp.center_id);
      assigned.push(item);
    }
  }
  log('INFO', 'ASSIGN', `${dryRun ? '[dry-run] ' : ''}Assigned ${assigned.length}`, {
    churn: assigned.filter((a) => a.track === 'churn').length,
    upsell: assigned.filter((a) => a.track === 'upsell').length,
    candidatesChurn: candidates.churn.length,
    candidatesUpsell: candidates.upsell.length,
    skipped,
  });
  return { assigned, skipped, candidates };
}

// ── Task in HubSpot, then the row; if the row fails the task is deleted (no orphan tasks)
async function assignOne({ opp, track, owner, due }) {
  const label = CASE_LABEL[caseOf(opp)] || opp.product;
  const task = await hs('POST', '/crm/v3/objects/tasks', {
    properties: {
      hs_timestamp: due.toISOString(),
      hs_task_subject: `${label}: ${opp.center_name || `centro ${opp.center_id}`}`,
      hs_task_body: taskBody(opp),
      hs_task_status: 'NOT_STARTED',
      hs_task_priority: 'HIGH',
      hs_task_type: 'CALL',
      hubspot_owner_id: owner.ownerId,
    },
    associations: [{
      to: { id: String(opp.hubspot_company_id) },
      types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: TASK_TO_COMPANY }],
    }],
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO opportunities.assignments
         (opportunity_id, center_id, hubspot_company_id, track, owner_id, owner_user_id, owner_name, hubspot_task_id, task_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'NOT_STARTED')`,
      [opp.id, opp.center_id, opp.hubspot_company_id, track, owner.ownerId, owner.userId, owner.name, task.id]);
    await client.query(
      `UPDATE opportunities.commercial_opportunity
          SET upsell_object = 'Task', upsell_owner_id = $1, upsell_owner_name = $2, hubspot_task_id = $3, updated_at = NOW()
        WHERE id = $4`,
      [owner.ownerId, owner.name, task.id, opp.id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    await hs('DELETE', `/crm/v3/objects/tasks/${task.id}`).catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  log('INFO', 'ASSIGN', 'Task created', { id: opp.id, track, owner: owner.name, task: task.id });
  await pushCompanyProps([String(opp.hubspot_company_id)]);
}

// ────── Company properties ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─── The latest assignment of each company (created in the last ACTIVITY_DAYS) to its "Oportunidad CS" properties. companyIds = null:
// ─── all of them (daily sync). Never throws: a failure here (e.g. the properties don't exist yet) is logged and the rest goes on.
async function pushCompanyProps(companyIds = null) {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (a.hubspot_company_id) a.*, o.product, o.opportunity_kind, o.trigger_details
         FROM opportunities.assignments a
         JOIN opportunities.commercial_opportunity o ON o.id = a.opportunity_id
        WHERE a.created_at >= NOW() - make_interval(days => $1)
          AND ($2::text[] IS NULL OR a.hubspot_company_id = ANY($2))
        ORDER BY a.hubspot_company_id, a.created_at DESC`, [ACTIVITY_DAYS, companyIds]);
    const inputs = rows.map((a) => {
      const day = new Date(a.created_at);
      return {
        id: String(a.hubspot_company_id),
        properties: {
          cs_opportunity_owner: a.owner_id,
          cs_opportunity_case: CASE_LABEL[caseOf(a)] || a.product,
          cs_opportunity_status: a.outcome || (a.closed_at ? 'closed' : 'pending'),
          cs_opportunity_date: String(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate())),
        },
      };
    });
    for (let i = 0; i < inputs.length; i += 100) {
      await hs('POST', '/crm/v3/objects/companies/batch/update', { inputs: inputs.slice(i, i + 100) });
    }
    return inputs.length;
  } catch (err) {
    log('WARN', 'ASSIGN', `Could not update the company properties: ${err.message}`);
    return 0;
  }
}

// ────── Card: assignment of each opportunity and the outcome ──────────────────────────────────────────────────────────────────────
async function assignmentsFor(opportunityIds) {
  if (!opportunityIds.length) return new Map();
  const { rows } = await pool.query(
    'SELECT * FROM opportunities.assignments WHERE opportunity_id = ANY($1::int[])', [opportunityIds]);
  return new Map(rows.map((r) => [r.opportunity_id, r]));
}

// ── What the card shows: who has it, whether it is the viewer's, the outcome and the buttons' labels
function cardAssignment(a, viewerUserId) {
  if (!a) return null;
  return {
    track: a.track,
    owner_name: a.owner_name,
    mine: !!viewerUserId && a.owner_user_id === String(viewerUserId),
    outcome: a.outcome,
    outcome_label: a.outcome ? OUTCOMES[a.track][a.outcome] : null,
    outcomes: OUTCOMES[a.track],
    lead: !!a.hubspot_lead_id && !['archived', 'deleted'].includes(a.lead_status),
    task_done: a.task_status === 'COMPLETED',
    // ── Only the owner of the task marks the outcome (the server checks it again)
    can_mark: !!viewerUserId && a.owner_user_id === String(viewerUserId),
  };
}

// ── Outcome picked on the card by a HubSpot user. positive / negative complete the task; positive on an upsell creates the lead
async function recordOutcome(opportunityId, outcome, userId) {
  if (!['positive', 'negative', 'no_answer'].includes(outcome)) {
    const err = new Error('Resultado no válido'); err.status = 400; throw err;
  }
  const who = await ownerByUserId(userId);
  if (!who) {
    const err = new Error('Tu usuario no es owner activo en HubSpot'); err.status = 403; throw err;
  }
  const { rows } = await pool.query(
    `SELECT a.*, COALESCE(c.name, c.commercial_name) AS center_name, o.product, o.opportunity_kind, o.trigger_details
       FROM opportunities.assignments a
       JOIN opportunities.commercial_opportunity o ON o.id = a.opportunity_id
       LEFT JOIN core.centers c ON c.nup_center_id = a.center_id
      WHERE a.opportunity_id = $1`, [opportunityId]);
  const a = rows[0];
  if (!a) {
    const err = new Error('Esta oportunidad no está asignada'); err.status = 404; throw err;
  }
  if (who.ownerId !== a.owner_id) {
    const err = new Error(`Solo ${a.owner_name || 'el owner de la tarea'} puede marcar el resultado`); err.status = 403; throw err;
  }

  await pool.query(
    `UPDATE opportunities.assignments SET outcome = $1, outcome_at = NOW(), outcome_owner_id = $2, updated_at = NOW()
      WHERE id = $3`, [outcome, who.ownerId, a.id]);

  if (outcome !== 'no_answer' && a.hubspot_task_id && a.task_status !== 'COMPLETED') {
    try {
      await hs('PATCH', `/crm/v3/objects/tasks/${a.hubspot_task_id}`, { properties: { hs_task_status: 'COMPLETED' } });
      await pool.query(
        `UPDATE opportunities.assignments SET task_status = 'COMPLETED', task_completed_at = NOW(), updated_at = NOW()
          WHERE id = $1`, [a.id]);
    } catch (err) {
      log('WARN', 'ASSIGN', `Could not complete task: ${err.message}`, { id: opportunityId });
    }
  }

  if (outcome === 'positive' && a.track === 'upsell' && !a.hubspot_lead_id) {
    const label = CASE_LABEL[caseOf(a)] || a.product;
    const lead = await hs('POST', '/crm/v3/objects/leads', {
      properties: {
        hs_lead_name: `${a.center_name || `Centro ${a.center_id}`} · ${label}`,
        hubspot_owner_id: who.ownerId,
        sdr_who_manages: who.ownerId,
      },
      associations: [{
        to: { id: String(a.hubspot_company_id) },
        types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: LEAD_TO_PRIMARY_COMPANY }],
      }],
    });
    await pool.query(
      `UPDATE opportunities.assignments SET hubspot_lead_id = $1, lead_status = 'open', updated_at = NOW() WHERE id = $2`,
      [lead.id, a.id]);
    log('INFO', 'ASSIGN', 'Lead created', { id: opportunityId, lead: lead.id, owner: who.name });
  }
  log('INFO', 'ASSIGN', 'Outcome recorded', { id: opportunityId, outcome, by: who.name });
  await pushCompanyProps([String(a.hubspot_company_id)]);
  const { rows: [fresh] } = await pool.query('SELECT * FROM opportunities.assignments WHERE id = $1', [a.id]);
  return fresh;
}

// ────── Sync: tasks, activity, closing ───────────────────────────────────────────────────────────────────────────────────────────
// ─── Tasks: status and owner from HubSpot (a task reassigned in HubSpot moves the assignment too). Deleted task = 'DELETED'.
// ─── Activity: calls, emails, meetings and notes with an owner (logged by a person, not automated) on the company after the assignment:
// ───   how many of each, first and last. Refreshed for ACTIVITY_DAYS after the assignment, also once it is closed (the call
// ───   often comes after the outcome or the task is ticked). The panel shows it in the opportunity.
// ─── Closed (stops counting as open) when the opportunity leaves pending, the outcome is positive/negative, or the task is done.
const ACTIVITY_TYPES = ['calls', 'emails', 'meetings', 'notes'];
const ACTIVITY_DAYS = 60;

async function activitySince(companyId, since) {
  const out = { calls: 0, emails: 0, meetings: 0, notes: 0, first: null, last: null };
  for (const type of ACTIVITY_TYPES) {
    const assoc = await hs('GET', `/crm/v4/objects/companies/${companyId}/associations/${type}?limit=500`);
    const ids = (assoc?.results || []).map((r) => r.toObjectId);
    if (!ids.length) continue;
    const props = await batchRead(type, ids, ['hs_timestamp', 'hubspot_owner_id']);
    for (const p of props.values()) {
      const t = p.hs_timestamp ? new Date(p.hs_timestamp) : null;
      if (!t || !p.hubspot_owner_id || t < since) continue;
      out[type] += 1;
      if (!out.first || t < out.first) out.first = t;
      if (!out.last || t > out.last) out.last = t;
    }
  }
  return out;
}

async function refreshActivity() {
  const { rows } = await pool.query(
    `SELECT id, opportunity_id, hubspot_company_id, created_at, calls, emails, meetings, notes, last_activity_at
       FROM opportunities.assignments WHERE created_at > NOW() - make_interval(days => $1)`, [ACTIVITY_DAYS]);
  let changed = 0;
  for (const a of rows) {
    try {
      const act = await activitySince(a.hubspot_company_id, new Date(a.created_at));
      const last = act.last ? act.last.getTime() : null;
      const prevLast = a.last_activity_at ? new Date(a.last_activity_at).getTime() : null;
      if (ACTIVITY_TYPES.every((t) => act[t] === a[t]) && last === prevLast) continue;
      await pool.query(
        `UPDATE opportunities.assignments
            SET calls = $1, emails = $2, meetings = $3, notes = $4, activity_at = $5, last_activity_at = $6, updated_at = NOW()
          WHERE id = $7`, [act.calls, act.emails, act.meetings, act.notes, act.first, act.last, a.id]);
      changed += 1;
    } catch (err) {
      log('WARN', 'ASSIGN', `Activity check failed: ${err.message}`, { id: a.opportunity_id });
    }
  }
  return changed;
}

async function syncAssignments() {
  const { rows: open } = await pool.query(
    `SELECT a.*, o.status AS opp_status
       FROM opportunities.assignments a
       JOIN opportunities.commercial_opportunity o ON o.id = a.opportunity_id
      WHERE a.closed_at IS NULL`);
  const tasks = await batchRead('tasks', open.map((a) => a.hubspot_task_id),
                                ['hs_task_status', 'hubspot_owner_id', 'hs_task_completion_date']);
  let changed = 0;
  for (const a of open) {
    const set = {};
    const t = a.hubspot_task_id ? tasks.get(String(a.hubspot_task_id)) : null;
    if (a.hubspot_task_id && !t) set.task_status = 'DELETED';
    if (t) {
      if (t.hs_task_status !== a.task_status) set.task_status = t.hs_task_status;
      if (t.hs_task_status === 'COMPLETED' && !a.task_completed_at) {
        set.task_completed_at = t.hs_task_completion_date ? new Date(t.hs_task_completion_date) : new Date();
      }
      if (t.hubspot_owner_id && String(t.hubspot_owner_id) !== a.owner_id) {
        const o = await ownerById(t.hubspot_owner_id);
        Object.assign(set, { owner_id: String(t.hubspot_owner_id), owner_user_id: o?.userId || null, owner_name: o?.name || null });
        await pool.query(
          `UPDATE opportunities.commercial_opportunity SET upsell_owner_id = $1, upsell_owner_name = $2, updated_at = NOW()
            WHERE id = $3`, [set.owner_id, set.owner_name, a.opportunity_id]);
      }
    }
    const status = set.task_status || a.task_status;
    const reason = a.opp_status !== 'pending' ? `oportunidad ${a.opp_status}`
      : ['positive', 'negative'].includes(a.outcome) ? `resultado ${a.outcome}`
      : status === 'COMPLETED' ? 'tarea completada'
      : status === 'DELETED' ? 'tarea borrada'
      : null;
    if (reason) Object.assign(set, { closed_at: new Date(), close_reason: reason });

    const keys = Object.keys(set);
    if (!keys.length) continue;
    await pool.query(
      `UPDATE opportunities.assignments SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = NOW()
        WHERE id = $${keys.length + 1}`, [...keys.map((k) => set[k]), a.id]);
    changed += 1;
  }
  const activity = await refreshActivity();
  const leads = await checkLeads();
  const companies = await pushCompanyProps();
  log('INFO', 'ASSIGN', 'Assignments synced', { open: open.length, changed, activity, companies, leadsChecked: leads.checked, leadsFixed: leads.fixed, leadsArchived: leads.archived });
  return { open: open.length, changed, activity, companies, leads };
}

// ── Leads we created: never left without owner. No hubspot_owner_id = archived; no sdr_who_manages = set back to the owner
async function checkLeads() {
  const { rows } = await pool.query(
    `SELECT id, opportunity_id, hubspot_lead_id FROM opportunities.assignments
      WHERE hubspot_lead_id IS NOT NULL AND lead_status IS DISTINCT FROM 'archived' AND lead_status IS DISTINCT FROM 'deleted'`);
  if (!rows.length) return { checked: 0, fixed: 0, archived: 0 };
  const leads = await batchRead('leads', rows.map((r) => r.hubspot_lead_id), ['hubspot_owner_id', 'sdr_who_manages']);
  let fixed = 0;
  let archived = 0;
  for (const r of rows) {
    const p = leads.get(String(r.hubspot_lead_id));
    let status = null;
    if (!p) status = 'deleted';
    else if (!p.hubspot_owner_id) {
      await hs('DELETE', `/crm/v3/objects/leads/${r.hubspot_lead_id}`);
      status = 'archived';
      archived += 1;
      log('INFO', 'ASSIGN', 'Lead without owner archived', { id: r.opportunity_id, lead: r.hubspot_lead_id });
    } else if (!p.sdr_who_manages) {
      await hs('PATCH', `/crm/v3/objects/leads/${r.hubspot_lead_id}`, { properties: { sdr_who_manages: p.hubspot_owner_id } });
      fixed += 1;
      log('INFO', 'ASSIGN', 'Lead sdr_who_manages set back', { id: r.opportunity_id, lead: r.hubspot_lead_id });
    }
    if (status) {
      await pool.query('UPDATE opportunities.assignments SET lead_status = $1, updated_at = NOW() WHERE id = $2', [status, r.id]);
    }
  }
  return { checked: rows.length, fixed, archived };
}

module.exports = {
  runAssignment, syncAssignments, checkLeads, recordOutcome, assignmentsFor, cardAssignment, taskBody, pushCompanyProps,
  WEEKLY_CAP, OUTCOMES, COMPANY_PROPERTIES,
};
