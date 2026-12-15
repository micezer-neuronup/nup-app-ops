// ────── Opportunities to CS: manual run of the sync ───────────────────────────────────────────────────────────────────────────────
// ─── Same as the daily cron in server.js: task status and owner, activity on the company, closing, and leads without owner.
// ─── Run: docker exec server-michael node server/scripts/syncAssignments.js
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const path = require('path');
const dotenv = require('dotenv');

const envFile = process.env.NODE_ENV === 'production' ? '../../.env.production' : '../../.env.development';
dotenv.config({ path: path.resolve(__dirname, envFile) });

const { pool } = require('../db/db');
const { syncAssignments } = require('../services/opportunityAssignment');

syncAssignments()
  .then((r) => console.log(JSON.stringify(r)))
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
    process.exit(process.exitCode || 0);
  });
