import pg from 'pg'

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
  /** Runs several statements with no parameters. */
  exec(sql: string): Promise<void>
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>
  /** Opens connections up front, so the first visitor does not wait for them. */
  warm(): Promise<void>
  close(): Promise<void>
}

// Everything lives in its own schema, so the database can be shared with other projects.
// Names are always schema-qualified: Supabase's transaction pooler does not keep a search_path.
const SCHEMA = `
create schema if not exists rebound;

create table if not exists rebound.users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique,
  password_hash text,
  exam text not null check (exam in ('JEE','NEET')),
  exam_date date,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists rebound.sessions (
  token_hash text primary key,
  user_id uuid not null references rebound.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on rebound.sessions(user_id);

create table if not exists rebound.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rebound.users(id) on delete cascade,
  kind text not null check (kind in ('mock','paper')),
  test_id text,
  title text not null,
  status text not null check (status in ('in_progress','submitted')),
  started_at timestamptz not null,
  submitted_at timestamptz,
  answers jsonb not null default '{}',
  score int,
  max_score int not null
);
create index if not exists attempts_user on rebound.attempts(user_id, started_at desc);

create table if not exists rebound.mistakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references rebound.users(id) on delete cascade,
  attempt_id uuid references rebound.attempts(id) on delete cascade,
  question_id text,
  subject text not null,
  chapter text not null,
  prompt text not null,
  notes text not null default '',
  reason text not null check (reason in ('concept','recall','calc','misread','guess','time')),
  reason_why text not null default '',
  marks_lost int not null check (marks_lost between 1 and 10),
  skipped boolean not null default false,
  status text not null check (status in ('untagged','open','fixed','superseded')),
  stage int not null default 0,
  review_count int not null default 0,
  due_on date,
  photo text,
  created_at timestamptz not null default now(),
  check (status <> 'open' or due_on is not null)
);
create index if not exists mistakes_user on rebound.mistakes(user_id, status, due_on);

create table if not exists rebound.reviews (
  id bigint generated always as identity primary key,
  user_id uuid not null references rebound.users(id) on delete cascade,
  mistake_id uuid not null references rebound.mistakes(id) on delete cascade,
  correct boolean not null,
  early boolean not null,
  day date not null,
  created_at timestamptz not null default now()
);
create index if not exists reviews_user on rebound.reviews(user_id, day);

create table if not exists rebound.shares (
  token text primary key,
  user_id uuid not null unique references rebound.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
`

/** Safe to run on every boot; the lock keeps two booting instances from racing. */
export async function migrate(db: Db) {
  await db.tx(async t => {
    await t.query('select pg_advisory_xact_lock(727001)')
    await t.exec(SCHEMA)
  })
}

export function pgDb(url: string): Db {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url)
  const pool = new pg.Pool({
    connectionString: url,
    // Traffic is encrypted. Supabase signs its pooler certificate with a private CA, so the chain is not checked.
    ssl: local ? undefined : { rejectUnauthorized: false },
    max: 8,
    connectionTimeoutMillis: 10_000,
    // Opening a connection to a distant database can take over a second, so never close idle ones.
    idleTimeoutMillis: 0,
    keepAlive: true,
  })
  pool.on('error', err => console.error('idle database connection failed:', err.message))
  const wrap = (c: pg.Pool | pg.PoolClient): Db => ({
    query: async <T>(sql: string, params?: unknown[]) => (await c.query(sql, params)).rows as T[],
    exec: async sql => { await c.query(sql) },
    tx: async fn => {
      const client = await pool.connect()
      let broken: Error | undefined
      try {
        await client.query('begin')
        const out = await fn(wrap(client))
        await client.query('commit')
        return out
      } catch (e) {
        await client.query('rollback').catch(err => { broken = err })
        throw e
      } finally {
        client.release(broken)
      }
    },
    warm: async () => {
      const clients = await Promise.allSettled(Array.from({ length: 5 }, () => pool.connect()))
      for (const c of clients) if (c.status === 'fulfilled') c.value.release()
    },
    close: () => pool.end(),
  })
  return wrap(pool)
}

/** In-process Postgres for tests and for running locally without any database. */
export async function memoryDb(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const lite = new PGlite()
  type Conn = Pick<InstanceType<typeof PGlite>, 'query' | 'exec'>
  const wrap = (c: Conn): Db => ({
    query: async <T>(sql: string, params?: unknown[]) => (await c.query(sql, params)).rows as T[],
    exec: async sql => { await c.exec(sql) },
    tx: fn => lite.transaction(t => fn(wrap(t as unknown as Conn))) as Promise<any>,
    warm: async () => {},
    close: () => lite.close(),
  })
  return wrap(lite)
}
