import 'server-only';
import postgres from 'postgres';

/**
 * Aceita a URL do jeito que costuma ser colada: com aspas, com "DATABASE_URL="
 * na frente, com espaços ou no formato do SQLAlchemy (postgresql+psycopg2://).
 */
function lerUrl(bruta: string | undefined): string {
  return (bruta ?? '')
    .trim()
    .replace(/^DATABASE_URL\s*=\s*/, '')
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .replace(/^postgres(ql)?\+\w+:/, 'postgresql:');
}

function hostDe(url: string): string | null {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
}

const url = lerUrl(process.env.DATABASE_URL);
const host = hostDe(url);

// Sem host válido o driver tenta 127.0.0.1:5432; avisa no log o motivo (sem a senha).
if (!host || ['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error(
    `[db] DATABASE_URL inválida: ${url ? `host "${host ?? 'ilegível'}"` : 'variável vazia'}. ` +
      'Use a URL do pooler do Supabase (…pooler.supabase.com:6543/postgres).',
  );
}

declare global {
  var __sql: ReturnType<typeof postgres> | undefined;
}

// O pooler do Supabase (porta 6543) não aceita prepared statements, nem duas
// consultas ao mesmo tempo na mesma conexão (max_pipeline): a segunda fica sem resposta.
export const sql =
  globalThis.__sql ??
  postgres(url, { prepare: false, max: 3, max_pipeline: 1, idle_timeout: 20, connect_timeout: 15 });

if (process.env.NODE_ENV !== 'production') globalThis.__sql = sql;
