const { log } = require('../utils/logger');

// ────── CS owners: who receives the opportunities ──────────────────────────────────────────────────────────────────────────────────
// ─── The owners always come live from HubSpot (crm/v3/owners): never stored, never hardcoded ids.
// ─── CS_OWNERS only says WHICH of them are CS, by email (the same person has a different owner id in the sandbox and in prod).
// ─── Before assigning anything, each email is checked against the live list: an email that is not there (left the company,
// ─── archived, typo) gets nothing and is logged.
// ─── userId: what hubspot.fetch adds to the card's calls (who is looking); ownerId: what goes in hubspot_owner_id.
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CS_OWNERS = {
  // ── Sandbox: test owners until CS gives the real list
  development: ['michael.ezeh@neuronup.com', 'alvaro.valdes@neuronup.com'],
  // ── Prod: pending (CS gives the names). Empty = nobody receives tasks
  production: [],
};

const CACHE_MS = 10 * 60 * 1000;
let cache = { at: 0, owners: null };

// ── Every active owner of the portal, live (cached 10 min so a card or a run doesn't call it once per opportunity)
async function fetchOwners({ fresh = false } = {}) {
  if (!fresh && cache.owners && Date.now() - cache.at < CACHE_MS) return cache.owners;
  const owners = [];
  let after;
  do {
    const url = new URL('https://api.hubapi.com/crm/v3/owners');
    url.searchParams.set('limit', '100');
    url.searchParams.set('archived', 'false');
    if (after) url.searchParams.set('after', after);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.HUBSPOT_TOKEN}` } });
    if (!res.ok) throw new Error(`HubSpot Owners API ${res.status}: ${await res.text()}`);
    const data = await res.json();
    owners.push(...(data.results || []).map((o) => ({
      ownerId: String(o.id),
      userId: o.userId != null ? String(o.userId) : null,
      name: `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email,
      email: (o.email || '').toLowerCase(),
    })));
    after = data.paging?.next?.after;
  } while (after);
  cache = { at: Date.now(), owners };
  return owners;
}

function csEmails() {
  const env = process.env.NODE_ENV === 'production' ? 'production' : 'development';
  return CS_OWNERS[env].map((e) => e.toLowerCase());
}

// ── CS owners that exist and are active in HubSpot right now (the ones in CS_OWNERS that aren't are logged and skipped)
async function getCsOwners({ fresh = false } = {}) {
  const owners = await fetchOwners({ fresh });
  const byEmail = new Map(owners.map((o) => [o.email, o]));
  const found = [];
  for (const email of csEmails()) {
    const owner = byEmail.get(email);
    if (owner) found.push(owner);
    else log('WARN', 'ASSIGN', `CS owner not active in HubSpot, skipped: ${email}`);
  }
  return found;
}

// ── Owner of a HubSpot user (the userId hubspot.fetch signs), or null
async function ownerByUserId(userId) {
  if (!userId) return null;
  const owners = await fetchOwners();
  return owners.find((o) => o.userId === String(userId)) || null;
}

async function ownerById(ownerId) {
  if (!ownerId) return null;
  const owners = await fetchOwners();
  return owners.find((o) => o.ownerId === String(ownerId)) || null;
}

module.exports = { fetchOwners, getCsOwners, ownerByUserId, ownerById };
