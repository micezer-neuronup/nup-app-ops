// ────── Opportunities to CS: manual run of the weekly assignment ────────────────────────────────────────────────────────────────────
// ─── Same as the Monday cron in server.js (services/opportunityAssignment.js): best churn and upsell opportunities to HubSpot tasks.
// ─── --dry-run: prints what would be assigned and to whom; writes nothing (neither HubSpot nor the DB).
// ─── Run: docker exec server-michael node server/scripts/assignOpportunities.js [--dry-run]
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const path = require('path');
const dotenv = require('dotenv');

const envFile = process.env.NODE_ENV === 'production' ? '../../.env.production' : '../../.env.development';
dotenv.config({ path: path.resolve(__dirname, envFile) });

const { pool } = require('../db/db');
const { runAssignment, WEEKLY_CAP } = require('../services/opportunityAssignment');
const { getCsOwners } = require('../services/csOwners');

const dryRun = process.argv.includes('--dry-run');

(async () => {
  const cs = await getCsOwners({ fresh: true });
  console.log(`CS activos en HubSpot: ${cs.map((o) => `${o.name} (${o.ownerId})`).join(', ') || 'ninguno'}`);
  console.log(`Tope semanal por persona: churn ${WEEKLY_CAP.churn}, upsell ${WEEKLY_CAP.upsell}`);
  const { assigned, skipped, candidates } = await runAssignment({ dryRun });
  if (candidates) console.log(`Candidatas: churn ${candidates.churn.length}, upsell ${candidates.upsell.length}`);
  console.table(assigned.map(({ opp, track, owner, due, byCompanyOwner }) => ({
    id: opp.id,
    track,
    centro: `${opp.center_id} ${opp.center_name || ''}`.trim().slice(0, 40),
    caso: `${opp.product}/${opp.opportunity_kind}`,
    score: opp.score,
    renueva: opp.trigger_details?.renewal_date || '',
    oferta: opp.trigger_details?.offer || '',
    owner: owner.name + (byCompanyOwner ? ' (owner empresa)' : ''),
    vence: due.toISOString().slice(0, 10),
  })));
  console.log(`${dryRun ? '[dry-run] ' : ''}Asignadas: ${assigned.length}. Fallidas o sin empresa: ${skipped}`);
})()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
    process.exit(process.exitCode || 0);
  });
