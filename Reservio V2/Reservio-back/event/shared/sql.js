const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 3000, statement_timeout: 5000 });
async function initialize() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS documents (kind text NOT NULL, id text NOT NULL, data jsonb NOT NULL, PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS outbox (id text PRIMARY KEY, message jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz);
      CREATE INDEX IF NOT EXISTS outbox_pending ON outbox(created_at) WHERE published_at IS NULL;
      CREATE TABLE IF NOT EXISTS inbox (id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS occupied_slots (slot_key text PRIMARY KEY, reservation_id text NOT NULL);
    `);
}
async function transaction(work) {
    const client = await pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}
const get = async (tx, kind, id, lock = false) => (await tx.query(`SELECT data FROM documents WHERE kind=$1 AND id=$2${lock ? ' FOR UPDATE' : ''}`, [kind, id])).rows[0]?.data;
const put = (tx, kind, value) => tx.query('INSERT INTO documents(kind,id,data) VALUES($1,$2,$3) ON CONFLICT(kind,id) DO UPDATE SET data=EXCLUDED.data', [kind, value._id, JSON.stringify(value)]);
const all = async (kind) => (await pool.query('SELECT data FROM documents WHERE kind=$1 ORDER BY id', [kind])).rows.map(row => row.data);
const emit = (tx, message) => tx.query('INSERT INTO outbox(id,message) VALUES($1,$2) ON CONFLICT DO NOTHING', [message.id, JSON.stringify(message)]);
async function consume(message, handler) {
    return transaction(async tx => {
        const inserted = await tx.query('INSERT INTO inbox(id) VALUES($1) ON CONFLICT DO NOTHING RETURNING id', [message.id]);
        if (!inserted.rowCount) return;
        await handler(tx, message);
    });
}
async function publish(producer) {
    await transaction(async tx => {
        const rows = (await tx.query('SELECT id,message FROM outbox WHERE published_at IS NULL ORDER BY created_at LIMIT 30 FOR UPDATE SKIP LOCKED')).rows;
        for (const row of rows) {
            await producer(row.message);
            await tx.query('UPDATE outbox SET published_at=now() WHERE id=$1', [row.id]);
        }
    });
}
module.exports = { pool, initialize, transaction, get, put, all, emit, consume, publish };
