import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { sql } from './db';

export type ItemRow = {
  pedido: number;
  /** Data/hora local da loja, 'YYYY-MM-DD HH:MM:SS' */
  data: string;
  situacao: string | null;
  valorTotal: number;
  valorEnvio: number;
  quantidade: number;
  pagamento: string | null;
  envio: string | null;
  produto: string | null;
  cliente: string;
  nome: string | null;
};

export type SalesData = {
  itens: ItemRow[];
  nascimentos: string[];
  /** Nome do cadastro (por CPF), só para quem tem pedido com número ou vazio no lugar do nome */
  nomesCadastro: Record<string, string>;
  ultimaSync: string | null;
  geradoEm: string;
};

export async function getSalesData(): Promise<SalesData> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');

  // fato_vendas guarda o horário da loja marcado como UTC ('2026-12-02 00:03:50+00:00');
  // os 19 primeiros caracteres são a data/hora local.
  const itens = await sql<ItemRow[]>`
    SELECT
      pedido_numero::int                    AS pedido,
      left(data_criacao::text, 19)          AS data,
      pedido_situacao                       AS situacao,
      coalesce(valor_total, 0)::float8      AS "valorTotal",
      coalesce(valor_envio, 0)::float8      AS "valorEnvio",
      coalesce(quantidade, 0)::float8       AS quantidade,
      pagamento_nome                        AS pagamento,
      envio_nome                            AS envio,
      produto_nome                          AS produto,
      cpf_cliente::text                     AS cliente,
      endereco_entrega_nome                 AS nome
    FROM public.fato_vendas
    WHERE data_criacao IS NOT NULL
  `;

  const nascimentos = await sql<{ d: string }[]>`
    SELECT left(data_nascimento::text, 10) AS d
    FROM public.dim_cliente
    WHERE data_nascimento IS NOT NULL
  `;

  const cadastro = await sql<{ cpf: string; nome: string }[]>`
    SELECT cpf::text AS cpf, max(nome) AS nome
    FROM public.dim_cliente
    WHERE nome IS NOT NULL AND cpf IN (
      SELECT cpf_cliente FROM public.fato_vendas
      WHERE endereco_entrega_nome IS NULL
         OR endereco_entrega_nome ~ '[0-9]{4}'
         OR endereco_entrega_nome !~ '[[:alpha:]]{2}'
    )
    GROUP BY 1
  `;

  let ultimaSync: string | null = null;
  try {
    const [row] = await sql<{ fim: Date | null }[]>`
      SELECT max(fim) AS fim FROM public.li_sync_log WHERE status = 'ok'
    `;
    ultimaSync = row?.fim ? new Date(row.fim).toISOString() : null;
  } catch {
    ultimaSync = null;
  }

  return {
    itens: itens.map((r) => ({ ...r })),
    nascimentos: nascimentos.map((r) => r.d),
    nomesCadastro: Object.fromEntries(cadastro.map((r) => [r.cpf, r.nome])),
    ultimaSync,
    geradoEm: new Date().toISOString(),
  };
}

/** Metas de faturamento por mês ('YYYY-MM' → valor), editadas no próprio painel. */
export async function getMetas(): Promise<Record<string, number>> {
  'use cache';
  cacheLife('minutes');
  cacheTag('metas');
  try {
    const rows = await sql<{ mes: string; valor: number }[]>`
      SELECT mes, valor::float8 AS valor FROM public.metas_mensais
    `;
    return Object.fromEntries(rows.map((r) => [r.mes, r.valor]));
  } catch {
    return {}; // tabela ainda não criada: usa a meta padrão
  }
}

export type MetaDia = { gasto: number; compras: number | null; valor: number | null };

/** Investimento e compras da Meta por dia ('YYYY-MM-DD' → valores). */
export async function getMetaDiario(): Promise<Record<string, MetaDia>> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');
  try {
    const rows = await sql<({ dia: string } & MetaDia)[]>`
      SELECT dia::text AS dia, gasto::float8 AS gasto, compras, valor_compras::float8 AS valor
      FROM public.meta_ads_diario
    `;
    return Object.fromEntries(rows.map(({ dia, ...r }) => [dia, { ...r }]));
  } catch {
    return {}; // tabela ainda não criada: gráfico sai sem investimento
  }
}

export type Ga4Totais = { sessoes: number; compras: number };

/** Sessões e compras do Google Analytics somadas entre dois dias ('YYYY-MM-DD'). */
export async function getGa4Totais(inicio: string, fim: string): Promise<Ga4Totais | null> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');
  try {
    const [row] = await sql<{ sessoes: number; compras: number }[]>`
      SELECT coalesce(sum(sessoes), 0)::int AS sessoes, coalesce(sum(compras), 0)::int AS compras
      FROM public.ga4_diario WHERE dia >= ${inicio}::date AND dia <= ${fim}::date
    `;
    return { sessoes: row.sessoes, compras: row.compras };
  } catch {
    return null; // tabela ainda não criada: simulador sai sem o dado real do Analytics
  }
}
