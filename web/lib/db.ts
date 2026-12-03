import 'server-only';
import postgres from 'postgres';

const url = (process.env.DATABASE_URL ?? '').replace(/^postgresql\+psycopg2:/, 'postgresql:');

declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
}

// O pooler do Supabase (porta 6543) não aceita prepared statements.
export const sql =
  globalThis.__sql ??
  postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 15 });

if (process.env.NODE_ENV !== 'production') globalThis.__sql = sql;
