// ────── HubSpot owners: read-only list ─────────────────────────────────────────────────────────────────────────────────────────────
// ─── Every owner of the portal (active and archived) with what the opportunity assignment needs:
// ───   ownerId: what goes in hubspot_owner_id (companies, tasks, leads) and in sdr_who_manages (stock control).
// ───   userId: what hubspot.fetch adds to the card's calls (who is looking). Same person; the two ids can differ (in the sandbox they match).
// ───   teams: HubSpot teams, to tell CS from sales.
// ─── Writes nothing. Run: docker exec server-michael node server/scripts/listHubspotOwners.js [--csv]
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const path = require('path');
const dotenv = require('dotenv');

const envFile = process.env.NODE_ENV === 'production' ? '../../.env.production' : '../../.env.development';
dotenv.config({ path: path.resolve(__dirname, envFile) });

const CSV = process.argv.includes('--csv');

async function fetchOwners(archived) {
  const out = [];
  let after;
  do {
    const url = new URL('https://api.hubapi.com/crm/v3/owners');
    url.searchParams.set('limit', '100');
    url.searchParams.set('archived', String(archived));
    if (after) url.searchParams.set('after', after);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.HUBSPOT_TOKEN}` } });
    if (!res.ok) throw new Error(`HubSpot Owners API ${res.status}: ${await res.text()}`);
    const data = await res.json();
    out.push(...(data.results || []).map((o) => ({ ...o, archived })));
    after = data.paging?.next?.after;
  } while (after);
  return out;
}

async function portal() {
  const res = await fetch('https://api.hubapi.com/account-info/v3/details', {
    headers: { Authorization: `Bearer ${process.env.HUBSPOT_TOKEN}` },
  });
  return res.ok ? res.json() : {};
}

(async () => {
  if (!process.env.HUBSPOT_TOKEN) throw new Error('HUBSPOT_TOKEN not set');
  const info = await portal();
  const owners = [...(await fetchOwners(false)), ...(await fetchOwners(true))]
    .sort((a, b) => a.archived - b.archived || `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));

  const rows = owners.map((o) => ({
    ownerId: o.id,
    userId: o.userId ?? '',
    name: `${o.firstName || ''} ${o.lastName || ''}`.trim(),
    email: o.email || '',
    teams: (o.teams || []).map((t) => t.name + (t.primary ? ' *' : '')).join(' | '),
    archived: o.archived ? 'sí' : 'no',
  }));

  if (CSV) {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    console.log(Object.keys(rows[0] || { ownerId: 0 }).join(','));
    rows.forEach((r) => console.log(Object.values(r).map(q).join(',')));
    return;
  }
  console.log(`Portal ${info.portalId ?? '?'} (${info.accountType ?? '?'}): ${rows.filter((r) => r.archived === 'no').length} activos, ` +
              `${rows.filter((r) => r.archived === 'sí').length} archivados`);
  console.table(rows);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
