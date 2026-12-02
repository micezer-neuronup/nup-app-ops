const { pool } = require('./db');
const { log } = require("../utils/logger");


const { getCompanyDataWithCache,getCompanyDataByNupCenterId  } = require('../services/hubspotServices');


async function getAnalyticsByCenterId(centerId) {
  if (!centerId) return null;
  
  try {
    log("INFO", "ANALYTICS", "Fetching analytics", { centerId });

    const totalsResult = await pool.query(
      `SELECT 
         COALESCE(SUM(total_logins), 0) AS total_logins,
         COALESCE(SUM(activities_started), 0) AS total_activities,
         COALESCE(SUM(sessions_created), 0) AS total_sessions_created,
         COALESCE(SUM(sessions_assigned), 0) AS total_sessions_assigned,
         COALESCE(SUM(sessions_started), 0) AS total_sessions_started,
         COALESCE(SUM(sessions_finished), 0) AS total_sessions_finished,
         COALESCE(SUM(tests_started), 0) AS total_tests_started,
         COALESCE(SUM(tests_finished), 0) AS total_tests_finished,
         COALESCE(SUM(reports_created), 0) AS total_reports_created,
         COALESCE(SUM(exercises_downloaded), 0) AS total_exercises,
         COALESCE(SUM(materials_downloaded), 0) AS total_materials,
         MAX(stat_date) AS last_activity_date
       FROM daily_stats 
       WHERE center_id = $1`,
      [String(centerId)]
    );
    
    const dailyResult = await pool.query(
      `SELECT 
         stat_date, active_therapists, total_logins, activities_started,
         sessions_created, sessions_assigned, sessions_started, sessions_finished,
         tests_started, tests_finished, reports_created, exercises_downloaded, materials_downloaded
       FROM daily_stats 
       WHERE center_id = $1 
       ORDER BY stat_date ASC`,
      [String(centerId)]
    );

    const featuresResult = await pool.query(
      `SELECT id, feature_name, requested_at, status
       FROM feature_requests
       WHERE center_id = $1
       ORDER BY requested_at DESC`,
      [String(centerId)]
    );

    // ✅ Nueva consulta para oportunidades comerciales
    const opportunitiesResult = await pool.query(
  `SELECT 
     o.id, 
     o.type, 
     o.product, 
     o.trigger_source, 
     o.trigger_details, 
     o.ai_justification, 
     o.status, 
     o.created_at, 
     o.updated_at,
     o.reported_at,
     o.total_tests_60d,
     o.active_days_60d,
     o.avg_daily_60d,
     o.score,
     COALESCE(
       (SELECT json_agg(
          json_build_object(
            'detected_at', d.detected_at,
            'total_tests_day', d.total_tests_day
          ) ORDER BY d.detected_at DESC
        )
        FROM opportunity_detections d
        WHERE d.opportunity_id = o.id
       ), '[]'::json
     ) AS detections
   FROM commercial_opportunity o
   WHERE o.center_id = $1
   ORDER BY o.created_at DESC`,
  [String(centerId)]
);

    if (dailyResult.rows.length === 0 && featuresResult.rows.length === 0 && opportunitiesResult.rows.length === 0) {
      log("WARN", "ANALYTICS", "No data found for center", { centerId });
      return null; 
    }

    log("INFO", "ANALYTICS", "Analytics fetched successfully", { centerId });
  
    return {
      totals: totalsResult.rows[0],
      daily: dailyResult.rows,
      feature_requests: featuresResult.rows,
      opportunities: opportunitiesResult.rows  // Nueva clave
    };
  } catch (error) {
    log("ERROR", "ANALYTICS", "Error fetching analytics", { error: error.message });
    return { error: error.message };
  }
}

async function updateFeatureRequestStatus(id, status) {
  try {
    const query = `
      UPDATE feature_requests 
      SET status = $2
      WHERE id = $1
      RETURNING *;
    `;
    const result = await pool.query(query, [id, status]);
    
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    console.error("❌ Error updating feature request status:", error);
    return { error: error.message };
  }
}

// Nueva función para actualizar el estado de una oportunidad comercial
async function updateOpportunityStatus(id, status) {
  try {
    const query = `
      UPDATE commercial_opportunity 
      SET status = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING *;
    `;
    const result = await pool.query(query, [id, status]);
    
    if (result.rows.length === 0) return null;
    return result.rows[0];
  } catch (error) {
    console.error("❌ Error updating opportunity status:", error);
    return { error: error.message };
  }
}


async function getAllOpportunities(filters = {}) {
  const { status, search, product } = filters;
  
  try {
    let query = `
      SELECT 
        o.id, 
        o.center_id,
        o.type, 
        o.product, 
        o.trigger_source, 
        o.trigger_details, 
        o.ai_justification,
        o.ai_brief,
        o.ai_brief_at,
        o.status,
        o.created_at, 
        o.updated_at,
        o.reported_at,
        o.total_tests_60d,
        o.active_days_60d,
        o.avg_daily_60d,
        o.score,
        o.opportunity_kind,
        o.upsell_object,
        o.upsell_owner_id,
        o.upsell_owner_name,
        COALESCE(
          (SELECT json_agg(
             json_build_object(
               'detected_at', d.detected_at,
               'total_tests_day', d.total_tests_day
             ) ORDER BY d.detected_at DESC
           )
           FROM opportunity_detections d
           WHERE d.opportunity_id = o.id
          ), '[]'::json
        ) AS detections
      FROM commercial_opportunity o
      WHERE o.status <> 'expired'
    `;

    const params = [];
    let paramIndex = 1;

    if (status) {
      query += ` AND o.status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }

    // Each module of the dashboard asks for the products it shows: one ('retention') or several, comma separated
    // ('assessments,sessions'): the modules are by action (Revisar, Uso alto…) and mix products.
    if (product) {
      query += ` AND o.product = ANY($${paramIndex})`;
      params.push(String(product).split(',').map((p) => p.trim()).filter(Boolean));
      paramIndex++;
    }

    if (search) {
      query += ` AND o.center_id::text ILIKE $${paramIndex}`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    query += ` ORDER BY o.created_at DESC`;

    const result = await pool.query(query, params);
    const opportunities = result.rows;

    // ── Local testing: no HubSpot calls. The sandbox doesn't have the centers, a miss is never cached, and searching one by
    // ── one made every load of the dashboard take minutes. Name, segment, market and company come from core.centers.
    // ── Explicit flag (not NODE_ENV): the server container can load .env.development, so NODE_ENV alone could turn it on in prod.
    if (process.env.OPPS_SKIP_HUBSPOT === 'true') {
      return enrichFromCenters(opportunities);
    }

    // 🔥 Ejecutar en SERIE (una por una) para evitar rate limit
    const enriched = [];
    for (const opp of opportunities) {
      try {
        const companyData = await getCompanyDataWithCache(opp.center_id);
        
        if (companyData && companyData.id) {
          enriched.push({
            ...opp,
            hubspot_company_id: companyData.id,
            hubspot_portal_id: companyData.portalId || null,
            hubspot_ui_domain: companyData.uiDomain || 'app.hubspot.com',
            center_name: companyData.properties?.commercial_name || `Centro ${opp.center_id}`,
            email: companyData.properties?.email || '-',
            phone: companyData.properties?.phone || '-',
            segment: companyData.properties?.segmento || '-',
            market: companyData.properties?.market_hubspot || '-',
            trigger_details: opp.trigger_details || null,
          });
        } else {
          enriched.push({
            ...opp,
            hubspot_company_id: null,
            hubspot_portal_id: null,
            hubspot_ui_domain: 'app.hubspot.com',
            center_name: `Centro ${opp.center_id}`,
            email: '-',
            phone: '-',
            segment: '-',
            market: '-',
            trigger_details: opp.trigger_details || null,
          });
        }
      } catch (error) {
        log("WARN", "HUBSPOT", `Error enriching opportunity ${opp.id}: ${error.message}`);
        enriched.push({
          ...opp,
          hubspot_company_id: null,
          hubspot_portal_id: null,
          hubspot_ui_domain: 'app.hubspot.com',
          center_name: `Centro ${opp.center_id}`,
          email: '-',
          phone: '-',
          segment: '-',
          market: '-',
          trigger_details: opp.trigger_details || null,
        });
      }
    }

    return enriched;

  } catch (error) {
    log("ERROR", "DB", `Error fetching opportunities: ${error.message}`);
    throw error;
  }
}

// ── Same fields as the HubSpot enrichment, from core.centers in one query (development only, see getAllOpportunities).
async function enrichFromCenters(opportunities) {
  const ids = [...new Set(opportunities.map((o) => String(o.center_id)))];
  const { rows } = await pool.query(
    `SELECT nup_center_id, hubspot_company_id, COALESCE(commercial_name, name) AS name, segment, market
     FROM core.centers WHERE nup_center_id = ANY($1)`,
    [ids]
  );
  const centers = new Map(rows.map((c) => [String(c.nup_center_id), c]));
  return opportunities.map((opp) => {
    const c = centers.get(String(opp.center_id));
    return {
      ...opp,
      hubspot_company_id: c?.hubspot_company_id || null,
      hubspot_portal_id: null,
      hubspot_ui_domain: 'app.hubspot.com',
      center_name: c?.name || `Centro ${opp.center_id}`,
      email: '-',
      phone: '-',
      segment: c?.segment || '-',
      market: c?.market || '-',
      trigger_details: opp.trigger_details || null,
    };
  });
}

// ── Usage per day of the opportunity's center in the last 60 days, with the metric of its module (same column and
// ── window as shared/scoring.py): tests_finished for 'assessments', sessions_finished for 'sessions'.
// ── 'retention' has no single metric: tests = sessions started and secondary = activities started or downloaded (the
// ── adoption signal: activities without sessions). secondary is null for the other modules (UsageChart draws it only if it comes).
// ── generate_series fills the days without usage with 0. recent = the last 30 days used for the trend.
async function getOpportunityUsage(opportunityId) {
  try {
    const result = await pool.query(
      `SELECT
         to_char(d.day, 'YYYY-MM-DD') AS date,
         COALESCE(SUM(CASE o.product WHEN 'sessions' THEN s.sessions_finished
                                     WHEN 'retention' THEN s.sessions_started
                                     ELSE s.tests_finished END), 0)::int AS tests,
         CASE WHEN MAX(o.product) = 'retention'
              THEN COALESCE(SUM(s.activities_started + s.exercises_downloaded + s.materials_downloaded), 0)::int END AS secondary,
         d.day >= CURRENT_DATE - INTERVAL '30 days' AS recent
       FROM commercial_opportunity o
       CROSS JOIN generate_series(CURRENT_DATE - INTERVAL '60 days', CURRENT_DATE - INTERVAL '1 day', INTERVAL '1 day') AS d(day)
       LEFT JOIN daily_stats s ON s.center_id::text = o.center_id::text AND s.stat_date = d.day::date
       WHERE o.id = $1
       GROUP BY d.day
       ORDER BY d.day ASC`,
      [opportunityId]
    );
    return result.rows;
  } catch (error) {
    log("ERROR", "DB", `Error fetching opportunity usage: ${error.message}`);
    throw error;
  }
}

// ── The AI brief ({summary, points}) as plain text for the HubSpot property: the summary and one "• " line per point.
function formatBrief(brief) {
  if (!brief || typeof brief.summary !== 'string') return null;
  const points = Array.isArray(brief.points) ? brief.points.map((p) => `• ${p}`) : [];
  return [brief.summary, ...points].join('\n');
}

async function assignUpsellOpportunity(opportunityId, { upsellObject, upsellOwnerId, upsellOwnerName }) {
  // 1. Obtener center_id, ai_brief y ai_justification de la oportunidad
  const result = await pool.query(
    `SELECT center_id, ai_justification, ai_brief FROM commercial_opportunity WHERE id = $1`,
    [opportunityId]
  );
  if (result.rows.length === 0) {
    throw new Error('Opportunity not found');
  }
  const centerId = result.rows[0].center_id;
  // El brief de IA si existe; si no, la plantilla de ai_justification
  const aiJustification = formatBrief(result.rows[0].ai_brief) || result.rows[0].ai_justification || '';

  // 2. Obtener companyId de HubSpot
  const companyData = await getCompanyDataByNupCenterId(centerId);
  if (!companyData || !companyData.id) {
    throw new Error('HubSpot company not found');
  }
  const companyId = companyData.id;

  // 3. PATCH a la compañía en HubSpot con las tres propiedades
  const patchPayload = {
    properties: {
      upsell_opportunity_object: upsellObject || '',
      upsell_opportunity_owner: upsellOwnerId || '',
      upsell_ai_justification: aiJustification
    }
  };

  const hsResponse = await fetch(
    `https://api.hubapi.com/crm/v3/objects/companies/${companyId}`,
    {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${process.env.HUBSPOT_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(patchPayload)
    }
  );

  if (!hsResponse.ok) {
    const errorText = await hsResponse.text();
    throw new Error(`HubSpot API error: ${hsResponse.status} - ${errorText}`);
  }

  // 4. Guardar en BD
  await pool.query(
    `UPDATE commercial_opportunity 
     SET upsell_object = $1, upsell_owner_id = $2, upsell_owner_name = $3, updated_at = NOW()
     WHERE id = $4`,
    [upsellObject || null, upsellOwnerId || null, upsellOwnerName || null, opportunityId]
  );

  return {
    upsellObject,
    upsellOwnerId,
    upsellOwnerName,
  };
}



module.exports = { 
  getAnalyticsByCenterId, 
  updateFeatureRequestStatus,
  updateOpportunityStatus,
  getAllOpportunities,
  getOpportunityUsage,
  assignUpsellOpportunity
};