import type { Ga4Totais, SalesData } from './data';
import type { Painel } from './metrics';

/**
 * O que aconteceu de verdade no período, só para comparar com a simulação: não entra em
 * nenhuma conta dela. null quando não há dado. Em períodos maiores que um mês, é a média mensal.
 */
export type RealDoMes = {
  /** Investimento na Meta com imposto */
  investimento: number | null;
  cps: number | null;
  ticket: number | null;
  /** Conversão do Google Analytics, em % */
  conversao: number | null;
  /** Parte do faturamento bruto que ficou depois dos cancelamentos, em % */
  quebra: number | null;
  visitas: number | null;
  /** Todos os pedidos feitos, inclusive os cancelados depois */
  pedidos: number;
  pedidosValidos: number;
  /** CPA e ROAS das compras que a Meta atribui aos anúncios (os mesmos da aba Financeiro) */
  cpa: number | null;
  roas: number | null;
  bruto: number;
  faturamento: number;
  porDia: { investimento: number | null; visitas: number | null; pedidos: number; faturamento: number };
};

type Anuncios = { gasto: number; cpa: number | null; roas: number | null } | null;

const razao = (a: number | null, b: number | null) => (a && b ? a / b : null);

export function calcularReal(dados: SalesData, p: Painel, ga4: Ga4Totais | null, anuncios: Anuncios): RealDoMes {
  // fato_vendas tem uma linha por item: conta cada pedido uma vez, com os cancelados
  const feitos = new Map<number, number>();
  for (const i of dados.itens) {
    const dia = i.data.slice(0, 10);
    if (dia >= p.periodo.inicio && dia <= p.corte) feitos.set(i.pedido, i.valorTotal - i.valorEnvio);
  }
  const bruto = [...feitos.values()].reduce((s, v) => s + v, 0);
  const kpi = (chave: string) => p.kpis.find((k) => k.chave === chave)!.valor;
  const faturamento = kpi('faturamento');
  const gasto = anuncios?.gasto ?? null;

  const meses = p.periodo.meses.filter((m) => m <= p.ultimoMes).length || 1;
  const dias = Math.round((Date.parse(p.corte) - Date.parse(p.periodo.inicio)) / 864e5) + 1;
  const por = (n: number) => <T extends number | null>(v: T) => (v == null ? v : v / n) as T;
  const mes = por(meses);
  const dia = por(dias);

  return {
    investimento: mes(gasto),
    cps: razao(gasto, ga4?.sessoes ?? null),
    ticket: kpi('ticket') || null,
    conversao: ga4?.sessoes ? (ga4.compras / ga4.sessoes) * 100 : null,
    quebra: bruto ? (faturamento / bruto) * 100 : null,
    visitas: mes(ga4?.sessoes ?? null),
    pedidos: mes(feitos.size),
    pedidosValidos: mes(kpi('pedidos')),
    cpa: anuncios?.cpa ?? null,
    roas: gasto ? (anuncios?.roas ?? null) : null,
    bruto: mes(bruto),
    faturamento: mes(faturamento),
    porDia: {
      investimento: dia(gasto),
      visitas: dia(ga4?.sessoes ?? null),
      pedidos: dia(feitos.size),
      faturamento: dia(faturamento),
    },
  };
}
