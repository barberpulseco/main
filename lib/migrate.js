// Applies supabase/migrations/NNN_name.sql files that haven't run yet, in order.
// Each file runs in its own transaction and is recorded in schema_migrations.
//
// Works through Supabase's transaction pooler (port 6543): the lock is a
// transaction-scoped advisory lock, so two cold-starting serverless instances
// can't apply the same file twice.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');
const LOCK_KEY = 7429001; // arbitrary constant shared by every instance

function listMigrations(dir = DIR) {
  return fs.readdirSync(dir)
    .filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: f.slice(0, 3), name: f, file: path.join(dir, f) }));
}

async function runPending(pool, { log = () => {} } = {}) {
  await pool.query(`create table if not exists schema_migrations (
    version text primary key, name text, applied_at timestamptz not null default now())`);
  await pool.query('alter table schema_migrations enable row level security');
  const applied = [];
  for (const m of listMigrations()) {
    const done = await pool.query('select 1 from schema_migrations where version = $1', [m.version]);
    if (done.rowCount) continue;
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
      // re-check under the lock: another instance may have just applied it
      const again = await client.query('select 1 from schema_migrations where version = $1', [m.version]);
      if (!again.rowCount) {
        await client.query(fs.readFileSync(m.file, 'utf8'));
        await client.query('insert into schema_migrations (version, name) values ($1, $2)', [m.version, m.name]);
        applied.push(m.name);
        log(`Applied migration ${m.name}`);
      }
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw new Error(`Migration ${m.name} failed: ${e.message}`);
    } finally {
      client.release();
    }
  }
  return applied;
}

module.exports = { listMigrations, runPending };
