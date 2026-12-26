import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { sql } from './db';
import { IMPOSTO_META_PADRAO } from './imposto-meta';
import { chaveProduto } from './numero';

export type ItemFin = {
  pedido: number;
  /** 'YYYY-MM-DD HH:MM:SS', horário da loja */
  data: string;
  situacao: string | null;
  total: number;
  envio: number;
  qtd: number;
  preco: number;
  precoEfetivo: number;
  custo: number | null;
  pagamento: string | null;
  envioNome: string | null;
  produto: string;
  cliente: string;
};

export type MetaMes = { mes: string; gasto: number; compras: number | null; valor: number | null };

export type Premissas = {
  cartao: number;
  pix: number;
  li: number;
  embalagem: number;
  motoboy: number;
  freteGratis: number;
  lucroDesejado: number;
  /** % que a Meta cobra de imposto sobre o gasto informado por ela */
  impostoMeta: number;
  regime: 'mei' | 'simples';
  aliquotaSimples: number;
  ajusteCusto: number;
  markupSuspeito: number;
  divisorSemCusto: number;
};

export const PREMISSAS_PADRAO: Premissas = {
  cartao: 4.99,
  pix: 1,
  li: 1,
  embalagem: 2,
  motoboy: 2,
  freteGratis: 14,
  lucroDesejado: 15,
  impostoMeta: IMPOSTO_META_PADRAO,
  regime: 'mei',
  aliquotaSimples: 4,
  ajusteCusto: 0,
  markupSuspeito: 2.5,
  divisorSemCusto: 2,
};

export type CustoFixo = { id: number; nome: string; valor: number };

export type DadosFinanceiro = {
  itens: ItemFin[];
  meta: MetaMes[];
  premissas: Premissas;
  fixos: CustoFixo[];
  /** chave do produto → custo real digitado */
  custosPeca: Record<string, number>;
  /** chave do produto → link no site */
  links: Record<string, string>;
};

/** Uma peça ativa no site, com o estoque de cada cor/tamanho ativo. */
export type PecaEstoque = {
  id: number;
  nome: string;
  url: string | null;
  /** Caminho da foto principal no CDN da Loja Integrada */
  imagem: string | null;
  /** `preco`: valor atual no site (promocional, se houver); null quando a loja não informa */
  variacoes: { nome: string | null; disponivel: number; preco: number | null }[];
};

/** Estoque das peças ativas, lido da Loja Integrada na sincronização. */
export async function getEstoque(): Promise<PecaEstoque[]> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');

  const rows = await sql<
    { id: number; nome: string; url: string | null; imagem: string | null; variacao: string | null; disponivel: number | null; preco: number | null }[]
  >`
    SELECT p.id::float8 AS id, p.nome, p.url, p.imagem, e.variacao, e.disponivel, e.preco::float8 AS preco
    FROM public.li_produto p
    LEFT JOIN public.li_estoque e ON e.produto_id = p.id AND e.ativo
    WHERE p.ativo
    ORDER BY p.id, e.ordem
  `;
  const pecas = new Map<number, PecaEstoque>();
  for (const r of rows) {
    let p = pecas.get(r.id);
    if (!p) {
      p = { id: r.id, nome: r.nome.trim(), url: r.url, imagem: r.imagem, variacoes: [] };
      pecas.set(r.id, p);
    }
    if (r.disponivel != null || r.variacao != null) {
      p.variacoes.push({ nome: r.variacao, disponivel: Math.max(0, r.disponivel ?? 0), preco: r.preco });
    }
  }
  return [...pecas.values()];
}

async function tentar<T>(fn: () => Promise<T>, padrao: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.error('[financeiro]', e);
    return padrao;
  }
}

export async function getFinanceiroData(): Promise<DadosFinanceiro> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');
  cacheTag('financeiro');

  const itens = await sql<ItemFin[]>`
    SELECT
      pedido_numero::int                                   AS pedido,
      left(data_criacao::text, 19)                         AS data,
      pedido_situacao                                      AS situacao,
      coalesce(valor_total, 0)::float8                     AS total,
      coalesce(valor_envio, 0)::float8                     AS envio,
      coalesce(quantidade, 0)::float8                      AS qtd,
      coalesce(preco_venda, 0)::float8                     AS preco,
      coalesce(preco_promocional, preco_venda, 0)::float8  AS "precoEfetivo",
      preco_custo::float8                                  AS custo,
      pagamento_nome                                       AS pagamento,
      envio_nome                                           AS "envioNome",
      coalesce(produto_nome, 'Sem nome')                   AS produto,
      cpf_cliente::text                                    AS cliente
    FROM public.fato_vendas
    WHERE data_criacao IS NOT NULL
  `;

  const meta = await tentar(
    () => sql<MetaMes[]>`
      SELECT mes, gasto::float8 AS gasto, compras, valor_compras::float8 AS valor
      FROM public.meta_ads_mensal ORDER BY mes
    `,
    [] as MetaMes[],
  );

  const premissas = await tentar(async () => {
    const [row] = await sql<{ dados: Partial<Premissas> }[]>`SELECT dados FROM public.fin_config WHERE id = 1`;
    return { ...PREMISSAS_PADRAO, ...(row?.dados ?? {}) };
  }, PREMISSAS_PADRAO);

  const fixos = await tentar(
    () => sql<CustoFixo[]>`
      SELECT id, nome, valor::float8 AS valor FROM public.fin_custo_fixo ORDER BY ordem, id
    `,
    [] as CustoFixo[],
  );

  const custosPeca = await tentar(async () => {
    const rows = await sql<{ produto: string; custo: number }[]>`
      SELECT produto, custo::float8 AS custo FROM public.fin_custo_peca
    `;
    return Object.fromEntries(rows.map((r) => [r.produto, r.custo]));
  }, {} as Record<string, number>);

  const links = await tentar(async () => {
    // Produtos ativos por último, para que prevaleçam quando dois têm o mesmo nome
    const rows = await sql<{ nome: string; url: string }[]>`
      SELECT nome, url FROM public.li_produto WHERE url IS NOT NULL ORDER BY ativo, id
    `;
    return Object.fromEntries(rows.map((r) => [chaveProduto(r.nome), r.url]));
  }, {} as Record<string, string>);

  return {
    itens: itens.map((r) => ({ ...r })),
    meta: meta.map((r) => ({ ...r })),
    premissas,
    fixos: fixos.map((r) => ({ ...r })),
    custosPeca,
    links,
  };
}
