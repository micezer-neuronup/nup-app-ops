const crypto = require('crypto');
const { log } = require('../utils/logger');

// ────── HubSpot card: signed requests and the iframe token ─────────────────────────────────────────────────────────────────────
// ─── The "Backend Integration" card in HubSpot (UI extension) calls us with hubspot.fetch. HubSpot signs those requests (v3):
// ─── X-HubSpot-Signature-v3 = base64(HMAC-SHA256(client secret of the app, method + uri + body + timestamp)), with
// ─── X-HubSpot-Request-Timestamp in ms; older than 5 minutes is rejected. HubSpot adds userId, portalId, userEmail and
// ─── appId to the query string, inside the signed URI, so they can be trusted.
// ─── Docs: developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/request-validation
// ─── The iframe HubSpot opens (openIframeModal) is NOT signed: the card gets a short-lived token for each opportunity
// ─── from the signed call and passes it in the iframe URL (/opp/[id]?t=...). Only with it the modal gets its data.
// ─── Env:
// ───   HUBSPOT_APP_CLIENT_SECRET: client secret of the HubSpot app (signature and, derived from it, the token key).
// ───   HUBSPOT_SIGNATURE_BASE_URL: public origin HubSpot calls (https://…), if the server sits behind a proxy that changes
// ───     host or protocol. Without it, the origin of the request.
// ───   HUBSPOT_SIGNATURE_DISABLED=true: local testing only (hubspot.fetch from the local dev server is not signed).
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const MAX_AGE_MS = 5 * 60 * 1000;
const TOKEN_TTL_S = 2 * 60 * 60;

// ── Characters HubSpot decodes in the URI before hashing (the rest stay encoded)
const DECODE = { '%3A': ':', '%2F': '/', '%3F': '?', '%40': '@', '%21': '!', '%24': '$', '%27': "'",
                 '%28': '(', '%29': ')', '%2A': '*', '%2C': ',', '%3B': ';' };

function secret() {
  return process.env.HUBSPOT_APP_CLIENT_SECRET || '';
}

function signedUri(req, protocol = req.protocol) {
  const origin = process.env.HUBSPOT_SIGNATURE_BASE_URL || `${protocol}://${req.get('host')}`;
  const uri = `${origin.replace(/\/$/, '')}${req.originalUrl}`.split('#')[0];
  return uri.replace(/%(3A|2F|3F|40|21|24|27|28|29|2A|2C|3B)/gi, (m) => DECODE[m.toUpperCase()]);
}

// ── URIs HubSpot may have signed. Behind a proxy that terminates TLS, Express sees http while HubSpot signed https: both are
// ── tried (the protocol adds no security here, the secret does). HUBSPOT_SIGNATURE_BASE_URL, if set, is the only one.
function candidateUris(req) {
  if (process.env.HUBSPOT_SIGNATURE_BASE_URL) return [signedUri(req)];
  return [...new Set([signedUri(req), signedUri(req, 'https'), signedUri(req, 'http')])];
}

function safeEqual(a, b) {
  const x = Buffer.from(a || '');
  const y = Buffer.from(b || '');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ── Express middleware: lets the request through only with a valid v3 signature
function verifyHubspotSignature(req, res, next) {
  if (process.env.HUBSPOT_SIGNATURE_DISABLED === 'true') return next();
  if (!secret()) {
    log('ERROR', 'HUBSPOT_CARD', 'HUBSPOT_APP_CLIENT_SECRET not set: signed endpoints are closed');
    return res.status(503).json({ error: 'Signature check not configured' });
  }
  const signature = req.get('X-HubSpot-Signature-v3');
  const timestamp = req.get('X-HubSpot-Request-Timestamp');
  if (!signature || !timestamp || Math.abs(Date.now() - Number(timestamp)) > MAX_AGE_MS) {
    log('WARN', 'HUBSPOT_CARD', 'Missing or old signature', { hasSignature: !!signature, timestamp });
    return res.status(401).json({ error: 'Invalid signature' });
  }
  const body = req.rawBody ?? (req.body && Object.keys(req.body).length ? JSON.stringify(req.body) : '');
  const uris = candidateUris(req);
  const ok = uris.some((uri) => safeEqual(
    crypto.createHmac('sha256', secret()).update(`${req.method}${uri}${body}${timestamp}`).digest('base64'),
    signature));
  if (!ok) {
    // ── The URI without the query (it carries the viewer's email). Same path as SERVER_URL + /api/hubspot/... = wrong secret;
    // ── different = the proxy changes the URL (set HUBSPOT_SIGNATURE_BASE_URL)
    log('WARN', 'HUBSPOT_CARD', 'Signature mismatch', { uris: uris.map((u) => u.split('?')[0]).join(' | '), bodyLength: body.length });
    return res.status(401).json({ error: 'Invalid signature' });
  }
  next();
}

// ── Iframe token: "<expiry in s>.<HMAC of opportunity id + expiry>", key derived from the client secret
function tokenKey() {
  return crypto.createHmac('sha256', secret()).update('opportunity-embed-token').digest();
}

function makeEmbedToken(opportunityId) {
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_S;
  const sig = crypto.createHmac('sha256', tokenKey()).update(`${opportunityId}.${exp}`).digest('base64url');
  return `${exp}.${sig}`;
}

function checkEmbedToken(opportunityId, token) {
  if (process.env.HUBSPOT_SIGNATURE_DISABLED === 'true') return true;
  if (!secret() || !token) return false;
  const [exp, sig] = String(token).split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = crypto.createHmac('sha256', tokenKey()).update(`${opportunityId}.${exp}`).digest('base64url');
  return safeEqual(expected, sig);
}

// ────── Case of an opportunity ──────────────────────────────────────────────────────────────────────────────────────────────────
// ─── Same rules and texts as dashboard/components/opp-dashboard/cases.ts (caseOf, CASES.source/what): change both together.
// ─── In Assessment, Revisar = any check reason except had_test_all_before (blocking reasons in PriorityBadge.tsx).
// ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CASE_LABEL = {
  assessment_upsell: 'Assessment · Ampliar plan',
  assessment_review: 'Assessment · Revisar',
  assessment_high_use: 'Assessment · Uso alto',
  sessions_high_use: 'Sesiones · Uso alto',
  sessions_review: 'Sesiones · Revisar',
  sessions_adoption: 'Sesiones · Baja finalización',
  retention_renewal: 'Retención · Renovación en riesgo',
  retention_adoption: 'Retención · Sin sesiones',
};

function caseOf(opp) {
  let td = opp.trigger_details;
  if (typeof td === 'string') {
    try { td = JSON.parse(td); } catch { td = {}; }
  }
  const kind = opp.opportunity_kind;
  if (opp.product === 'assessments') {
    if (kind === 'expansion') return 'assessment_high_use';
    const reasons = Array.isArray(td?.check_reasons) ? td.check_reasons : [];
    return reasons.some((r) => r !== 'had_test_all_before') ? 'assessment_review' : 'assessment_upsell';
  }
  if (opp.product === 'sessions') {
    return { high_use: 'sessions_high_use', access_review: 'sessions_review', adoption: 'sessions_adoption' }[kind] || null;
  }
  if (opp.product === 'retention') {
    return { renewal: 'retention_renewal', adoption: 'retention_adoption' }[kind] || null;
  }
  return null;
}

// ── What the card shows for each pending opportunity: case, why it is there, the plan to offer and the iframe token
function cardItem(opp) {
  let td = opp.trigger_details;
  if (typeof td === 'string') {
    try { td = JSON.parse(td); } catch { td = {}; }
  }
  const key = caseOf(opp);
  return {
    id: opp.id,
    case: key,
    label: CASE_LABEL[key] || opp.product,
    reason: td?.track_reason || null,
    priority: td?.priority || null,
    offer: td?.offer || null,
    detected_at: opp.created_at,
    token: makeEmbedToken(opp.id),
  };
}

module.exports = { verifyHubspotSignature, makeEmbedToken, checkEmbedToken, caseOf, cardItem, CASE_LABEL };
