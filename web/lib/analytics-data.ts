import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import { sql } from './db';

export type DiaGa4 = {
  /** 'YYYY-MM-DD' */
  dia: string;
  sessoes: number;
  engajadas: number;
  usuarios: number;
  novos: number;
  /** Tempo com a página em primeiro plano, em segundos */
  segundos: number;
  visualizacoes: number;
  verProduto: number;
  addCarrinho: number;
  verCarrinho: number;
  checkout: number;
  compras: number;
  receita: number;
};

export type Recorte = 'canal' | 'origem' | 'campanha' | 'entrada' | 'cidade' | 'pagina' | 'peca';

/** Soma dos meses do período escolhido */
export type LinhaRecorte = {
  recorte: Recorte;
  valor: string;
  sessoes: number;
  engajadas: number;
  segundos: number;
  visualizacoes: number;
  usuarios: number;
  carrinhos: number;
  compras: number;
  receita: number;
};

/** Pessoas diferentes no período, contadas uma vez cada, e quantas chegaram a cada etapa */
export type UsuariosPeriodo = {
  chave: string;
  usuarios: number;
  /** Fizeram a primeira visita dentro do período */
  novos: number;
  produto: number;
  carrinho: number;
  checkout: number;
  compra: number;
};

export type DadosAnalytics = {
  dias: DiaGa4[];
  periodos: UsuariosPeriodo[];
  recortes: LinhaRecorte[];
  /** 'YYYY-MM-DD' → pedidos feitos na loja (Loja Integrada) */
  pedidos: Record<string, number>;
};

export async function getAnalyticsData(meses: string[]): Promise<DadosAnalytics> {
  'use cache';
  cacheLife('minutes');
  cacheTag('vendas');

  const [dias, periodos, recortes, pedidos] = await Promise.all([
    sql<DiaGa4[]>`
      SELECT dia::text AS dia, sessoes, engajadas, usuarios, novos, segundos::float8 AS segundos, visualizacoes,
             ver_produto AS "verProduto", add_carrinho AS "addCarrinho", ver_carrinho AS "verCarrinho",
             checkout, compras, receita::float8 AS receita
      FROM public.ga4_diario ORDER BY dia
    `,
    sql<UsuariosPeriodo[]>`
      SELECT chave, usuarios, novos, pessoas_produto AS produto, pessoas_carrinho AS carrinho,
             pessoas_checkout AS checkout, pessoas_compra AS compra
      FROM public.ga4_periodo
    `,
    sql<LinhaRecorte[]>`
      SELECT recorte, valor, sum(sessoes)::int AS sessoes, sum(engajadas)::int AS engajadas,
             sum(segundos)::float8 AS segundos, sum(visualizacoes)::int AS visualizacoes, sum(usuarios)::int AS usuarios,
             sum(carrinhos)::int AS carrinhos, sum(compras)::int AS compras, sum(receita)::float8 AS receita
      FROM public.ga4_recorte_mensal WHERE mes IN ${sql(meses)} GROUP BY recorte, valor
    `,
    sql<{ dia: string; n: number }[]>`
      SELECT left(data_criacao::text, 10) AS dia, count(DISTINCT pedido_numero)::int AS n
      FROM public.fato_vendas WHERE data_criacao IS NOT NULL GROUP BY 1
    `,
  ]);

  return {
    dias: dias.map((r) => ({ ...r })),
    periodos: periodos.map((r) => ({ ...r })),
    recortes: recortes.map((r) => ({ ...r })),
    pedidos: Object.fromEntries(pedidos.map((r) => [r.dia, r.n])),
  };
}
