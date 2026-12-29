import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    pass TEXT,
    google_sub TEXT UNIQUE,
    verified BOOLEAN NOT NULL DEFAULT FALSE,
    bullet INTEGER NOT NULL DEFAULT 1200,
    blitz INTEGER NOT NULL DEFAULT 1200,
    rapid INTEGER NOT NULL DEFAULT 1200,
    created BIGINT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS users_name ON users (lower(username));
  CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email));
  CREATE TABLE IF NOT EXISTS sessions (
    hash TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS codes (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    hash TEXT NOT NULL,
    expires BIGINT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, kind)
  );
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    white BIGINT NOT NULL REFERENCES users(id),
    black BIGINT NOT NULL REFERENCES users(id),
    tc TEXT NOT NULL,
    category TEXT NOT NULL,
    rated BOOLEAN NOT NULL,
    moves TEXT NOT NULL,
    result TEXT NOT NULL,
    reason TEXT NOT NULL,
    w_rating INTEGER NOT NULL,
    b_rating INTEGER NOT NULL,
    w_diff INTEGER NOT NULL,
    b_diff INTEGER NOT NULL,
    created BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS games_white ON games (white, created);
  CREATE INDEX IF NOT EXISTS games_black ON games (black, created);
`;
const INT8 = 20; // BIGINT chega como texto por padrão; aqui todos cabem num Number

const wrap = run => ({
  /** Todas as linhas. */
  all: async (sql, ...args) => (await run(sql, args)).rows,
  /** Primeira linha, ou undefined. */
  one: async (sql, ...args) => (await run(sql, args)).rows[0],
});

/** Com url: Postgres externo (Neon, por exemplo). Sem url: Postgres embutido, salvo na pasta file. */
export async function openDb({ url, file }) {
  if (url) {
    const { default: pg } = await import('pg');
    pg.types.setTypeParser(INT8, Number);
    const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 20e3 });
    pool.on('error', e => console.error('Conexão com o banco caiu:', e.message)); // a próxima consulta reconecta
    await pool.query(SCHEMA);
    return {
      ...wrap((s, a) => pool.query(s, a)),
      async tx(fn) {
        const c = await pool.connect();
        let broken;
        try {
          await c.query('BEGIN');
          const r = await fn(wrap((s, a) => c.query(s, a)));
          await c.query('COMMIT');
          return r;
        } catch (e) { await c.query('ROLLBACK').catch(x => { broken = x; }); throw e; } finally { c.release(broken); }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (file) mkdirSync(dirname(file), { recursive: true });
  const db = await PGlite.create(file ?? 'memory://', { parsers: { [INT8]: Number } });
  await db.exec(SCHEMA);
  return { ...wrap((s, a) => db.query(s, a)), tx: fn => db.transaction(t => fn(wrap((s, a) => t.query(s, a)))), close: () => db.close() };
}
