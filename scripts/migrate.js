// Applies pending supabase/migrations/*.sql to DATABASE_URL. Safe to re-run.
try { process.loadEnvFile?.('.env'); } catch {}
const { pool } = require('../lib/db');
const { runPending } = require('../lib/migrate');
(async () => {
  const applied = await runPending(pool, { log: console.log });
  console.log(applied.length ? `Done: ${applied.length} migration(s) applied.` : 'Already up to date.');
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
