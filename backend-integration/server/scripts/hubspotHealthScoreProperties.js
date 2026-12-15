// ────── HubSpot: "Health score: motivos" property of the company ───────────────────────────────────────────────────────────────────
// ─── scripts/amplitude/daily_events.py (sync_hubspot_metrics) writes every day, next to health_score, why the centre has that score
// ─── (scripts/health_score/model.py, reasons_of): e.g. "Sin conexión en 60 días · Perfil de riesgo alto: …". See HEALTH_SCORE.md.
// ─── This lists whether it exists and, only with --apply, creates it (group companyinformation). It never changes an existing one.
// ─── Run: docker exec server-michael node server/scripts/hubspotHealthScoreProperties.js [--apply]
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const path = require('path');
const dotenv = require('dotenv');

const envFile = process.env.NODE_ENV === 'production' ? '../../.env.production' : '../../.env.development';
dotenv.config({ path: path.resolve(__dirname, envFile) });

const HUBSPOT_TOKEN = process.env.HUBSPOT_TOKEN;
const APPLY = process.argv.includes('--apply');
const GROUP = 'companyinformation';

const PROPERTIES = [
  {
    name: 'health_score_reasons',
    label: 'Health score: motivos',
    type: 'string',
    fieldType: 'textarea',
    description: 'Por qué el centro tiene ese health score (señales de riesgo de uso y de perfil). Lo escribe el job diario.',
  },
];

const hs = async (url, body) => {
  const response = await fetch(`https://api.hubapi.com${url}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${HUBSPOT_TOKEN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
};

async function main() {
  console.log(`HubSpot company health score properties (${APPLY ? 'APPLY: missing ones are created' : 'dry run: nothing is created'})...`);
  try {
    const r = await hs('/crm/v3/properties/companies');
    if (!r.ok) throw new Error(`company properties (${r.status}): ${String(r.data.message || '').slice(0, 200)}`);
    const existing = new Map(r.data.results.map(p => [p.name, p]));

    let missing = 0;
    for (const prop of PROPERTIES) {
      const found = existing.get(prop.name);
      if (found) {
        const sameType = found.type === prop.type;
        console.log(`  ${prop.name}: exists (${found.type}${sameType ? '' : `, EXPECTED ${prop.type}: check it`})`);
        continue;
      }
      missing++;
      if (!APPLY) { console.log(`  ${prop.name}: MISSING (${prop.type} / ${prop.fieldType}) "${prop.label}"`); continue; }
      const created = await hs('/crm/v3/properties/companies', { ...prop, groupName: GROUP });
      console.log(`  ${prop.name}: ${created.ok ? 'created' : `NOT created (${created.status}: ${String(created.data.message || '').slice(0, 200)})`}`);
      if (!created.ok) process.exitCode = 1;
    }
    if (!APPLY && missing) console.log(`\n${missing} missing. Run again with --apply to create them.`);
  } catch (error) {
    console.error(`Fatal error: ${error.message}`);
    process.exitCode = 1;
  } finally {
    process.exit(process.exitCode || 0);
  }
}

main();
