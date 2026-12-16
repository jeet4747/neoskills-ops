const { Pool } = require('pg');
const path = require('path');

let pool = null;
let pgliteInstance = null;

function isPgliteUrl(url) {
  return typeof url === 'string' && url.startsWith('pglite://');
}

function getPglite() {
  if (pgliteInstance) return pgliteInstance;
  const { PGlite } = require('@electric-sql/pglite');
  const raw = process.env.DATABASE_URL.slice('pglite://'.length);
  const dataDir = raw && raw !== 'memory' ? path.resolve(process.cwd(), raw) : undefined;
  pgliteInstance = new PGlite(dataDir);
  return pgliteInstance;
}

async function runPgliteQuery(target, text, params) {
  try {
    return await target.query(text, params);
  } catch (err) {
    if ((!params || params.length === 0) && /multiple commands/i.test(err.message)) {
      const results = await target.exec(text);
      return results[results.length - 1] || { rows: [], rowCount: 0 };
    }
    throw err;
  }
}

function getPool() {
  if (pool) return pool;
  if (!process.env.DATABASE_URL) return null;
  if (isPgliteUrl(process.env.DATABASE_URL)) {
    const db = getPglite();
    pool = {
      query: (text, params) => runPgliteQuery(db, text, params),
      connect: async () => ({
        query: (text, params) => runPgliteQuery(db, text, params),
        release: () => {},
      }),
    };
    return pool;
  }
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  pool.on('error', (err) => console.error('Pool error:', err.message));
  return pool;
}

async function query(text, params) {
  if (isPgliteUrl(process.env.DATABASE_URL)) {
    return runPgliteQuery(getPglite(), text, params);
  }
  const p = getPool();
  if (!p) throw new Error('No database configured');
  return p.query(text, params);
}

async function withTransaction(fn) {
  if (isPgliteUrl(process.env.DATABASE_URL)) {
    return getPglite().transaction(async (tx) => {
      const client = { query: (text, params) => runPgliteQuery(tx, text, params) };
      return fn(client);
    });
  }
  const p = getPool();
  if (!p) throw new Error('No database configured');
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { getPool, query, withTransaction };
