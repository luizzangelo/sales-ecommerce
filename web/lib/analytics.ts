import { CANAIS_PAGOS, type DadosAnalytics, type DiaGa4, type LinhaRecorte, type Recorte } from './analytics-data';
import { comImpostoMeta } from './imposto-meta';
import { hojeSaoPaulo, rotuloMesCurto } from './metrics';
import {
  deslocarData, equivalentesDe, opcoesDoSeletor, periodoAnterior, tamanhoEmMeses, type Periodo,
} from './periodo';

type Totais = Omit<DiaGa4, 'dia' | 'usuarios'>;

const ZERO: Totais = {
  sessoes: 0, engajadas: 0, novos: 0, segundos: 0, visualizacoes: 0, verProduto: 0,
  addCarrinho: 0, verCarrinho: 0, checkout: 0, compras: 0, receita: 0,
};
const CAMPOS = Object.keys(ZERO) as (keyof Totais)[];

function somar(dias: DiaGa4[]): Totais {
  const t = { ...ZERO };
  for (const d of dias) for (const c of CAMPOS) t[c] += d[c];
  return t;
}

const razao = (a: number, b: number) => (b > 0 ? a / b : null);

/** Taxas a partir dos totais (conversão em %). */
function taxas(t: Totais) {
  const p = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
  return {
    conversao: p(t.compras, t.sessoes),
    paginasPorSessao: razao(t.visualizacoes, t.sessoes),
  };
}

const CANAIS: Record<string, string> = {
  'Paid Social': 'Social pago (anúncios)',
  'Organic Social': 'Social orgânico',
  'Paid Search': 'Busca paga (Google Ads)',
  'Organic Search': 'Busca orgânica (Google)',
  'Paid Shopping': 'Shopping pago',
  'Organic Shopping': 'Shopping orgânico',
  'Paid Other': 'Outros pagos',
  'Paid Video': 'Vídeo pago',
  'Organic Video': 'Vídeo orgânico',
  'Cross-network': 'Performance Max (Google Ads)',
  Direct: 'Direto (digitou ou salvou o link)',
  Referral: 'Links em outros sites',
  'AI Assistant': 'Assistentes de IA (ChatGPT e outros)',
  Email: 'E-mail',
  Display: 'Display',
  SMS: 'SMS',
  Unassigned: 'Não identificado',
};

function nomeValor(recorte: Recorte, v: string) {
  if (v === '(not set)' || v === '') return 'Não informado';
  if (v === '(other)') return 'Outros';
  if (recorte === 'canal') return CANAIS[v] ?? v;
  if (recorte === 'origem') return v === '(direct) / (none)' ? 'Direto' : v;
  if (recorte === 'campanha') {
    return { '(direct)': 'Direto (sem campanha)', '(organic)': 'Orgânico (sem campanha)', '(referral)': 'Links em outros sites (sem campanha)' }[v] ?? v;
  }
  if ((recorte === 'pagina' || recorte === 'entrada') && v === '/') return '/ (página inicial)';
  return v;
}

export type LinhaTabela = Omit<LinhaRecorte, 'recorte' | 'valor'> & { nome: string };

type Ordem = 'sessoes' | 'visualizacoes' | 'usuarios';

function agrupar(linhas: LinhaRecorte[], recorte: Recorte, ordem: Ordem, max: number) {
  const mapa = new Map<string, LinhaTabela>();
  for (const l of linhas) {
    if (l.recorte !== recorte) continue;
    const nome = nomeValor(recorte, l.valor);
    const a = mapa.get(nome) ?? {
      nome, sessoes: 0, engajadas: 0, segundos: 0, visualizacoes: 0, usuarios: 0, carrinhos: 0, compras: 0, receita: 0,
    };
    a.sessoes += l.sessoes;
    a.engajadas += l.engajadas;
    a.segundos += l.segundos;
    a.visualizacoes += l.visualizacoes;
    a.usuarios += l.usuarios;
    a.carrinhos += l.carrinhos;
    a.compras += l.compras;
    a.receita += l.receita;
    mapa.set(nome, a);
  }
  return [...mapa.values()].filter((l) => l[ordem] > 0).sort((a, b) => b[ordem] - a[ordem]).slice(0, max);
}

/**
 * Falhas de medição: 2 ou mais dias completos seguidos com menos de 10% das
 * sessões normais (mediana dos 28 dias medidos anteriores).
 */
function falhasDeMedicao(dias: DiaGa4[], hoje: string) {
  const medidos: number[] = [];
  const falhas: { desde: string; ate: string; dias: number; normal: number }[] = [];
  let aberta: (typeof falhas)[number] | null = null;
  for (const x of dias) {
    if (x.dia >= hoje) break;
    const base = medidos.slice(-28).sort((a, b) => a - b);
    const mediana = base.length === 28 ? base[14] : 0;
    if (mediana >= 20 && x.sessoes < mediana * 0.1) {
      if (aberta) { aberta.ate = x.dia; aberta.dias++; }
      else falhas.push((aberta = { desde: x.dia, ate: x.dia, dias: 1, normal: mediana }));
    } else {
      medidos.push(x.sessoes);
      aberta = null;
    }
  }
  return falhas.filter((f) => f.dias >= 2);
}

export type Curva = 'A' | 'B' | 'C';
export type LinhaPeca = {
  nome: string;
  vistos: number;
  carrinhos: number;
  comprados: number;
  receita: number;
  ticket: number | null;
  /** Taxas em % */
  taxaCarrinho: number | null;
  taxaConversao: number | null;
  carrinhoCompra: number | null;
  curva: Curva;
  cobertura60: number;
  cobertura90: number;
  cobertura180: number;
};

/**
 * Tabela de peças, com as regras da planilha de gestão de estoque: curva ABC pela
 * receita acumulada (A até 65%, B até 90%) e cobertura pelo ritmo de venda do período.
 */
function tabelaPecas(linhas: LinhaTabela[], diasMedidos: number): LinhaPeca[] {
  const total = linhas.reduce((s, l) => s + l.receita, 0);
  const curva = new Map<string, Curva>();
  let acumulado = 0;
  for (const l of [...linhas].sort((a, b) => b.receita - a.receita)) {
    acumulado += l.receita;
    const parte = total > 0 ? acumulado / total : 1;
    curva.set(l.nome, l.receita > 0 && parte <= 0.65 ? 'A' : l.receita > 0 && parte <= 0.9 ? 'B' : 'C');
  }
  const p = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
  const cobrir = (n: number, dias: number) => (diasMedidos > 0 ? Math.ceil((n * dias) / diasMedidos) : 0);
  return linhas.map((l) => ({
    nome: l.nome, vistos: l.visualizacoes, carrinhos: l.carrinhos, comprados: l.compras, receita: l.receita,
    ticket: razao(l.receita, l.compras),
    taxaCarrinho: p(l.carrinhos, l.visualizacoes),
    taxaConversao: p(l.compras, l.visualizacoes),
    carrinhoCompra: p(l.compras, l.carrinhos),
    curva: curva.get(l.nome)!,
    cobertura60: cobrir(l.compras, 60), cobertura90: cobrir(l.compras, 90), cobertura180: cobrir(l.compras, 180),
  }));
}

/**
 * Mês em que menos de 10% das visitas aparecem como anúncio, mesmo com investimento:
 * os links dos anúncios estavam sem marcação e o Google contou essas visitas em outros canais.
 */
const MINIMO_IDENTIFICADO = 0.1;

export type Cps = {
  /** Custo por sessão com e sem imposto; null quando não dá para calcular */
  valor: number | null;
  sem: number | null;
  gasto: number;
  sessoes: number;
};

const cps = (gasto: number, gastoSem: number, sessoes: number): Cps => ({
  valor: gasto > 0 ? razao(gasto, sessoes) : null,
  sem: gastoSem > 0 ? razao(gastoSem, sessoes) : null,
  gasto, sessoes,
});

/** CPS geral: todo o investimento ÷ todas as sessões. `gastos` vem por mês ou por dia. */
function cpsGeral(gastos: [string, number][], sessoes: number, imposto: number) {
  return cps(
    gastos.reduce((s, [data, v]) => s + comImpostoMeta(v, data, imposto), 0),
    gastos.reduce((s, [, v]) => s + v, 0),
    sessoes,
  );
}

/** CPS mídia: investimento ÷ sessões de anúncio, só nos meses em que elas foram identificadas. */
function cpsMidia(d: DadosAnalytics, meses: string[]) {
  const comGasto = meses.filter((m) => d.gastoMes[m] > 0);
  const usados = comGasto.filter((m) => {
    const todas = d.dias.reduce((s, x) => (x.dia.startsWith(m) ? s + x.sessoes : s), 0);
    return (d.sessoesPagas[m] ?? 0) >= Math.max(1, todas * MINIMO_IDENTIFICADO);
  });
  const sessoes = usados.reduce((s, m) => s + d.sessoesPagas[m], 0);
  return {
    ...cpsGeral(usados.map((m) => [m, d.gastoMes[m]]), sessoes, d.impostoMeta),
    /** Meses com investimento, e quantos deles ficaram fora da conta */
    meses: comGasto.length,
    fora: comGasto.length - usados.length,
  };
}

export type PontoTrafego = Totais & { rotulo: string; dica: string; usuarios: number | null; falhou: boolean };

/** `d.recortes` já vem somado para os meses de `periodo`. */
export function calcularAnalytics(d: DadosAnalytics, periodo: Periodo) {
  const hoje = hojeSaoPaulo();
  const mesHoje = hoje.slice(0, 7);
  const comDados = d.dias.filter((x) => x.sessoes > 0);
  if (!comDados.length) return null;
  const primeiroMes = comDados[0].dia.slice(0, 7);

  const ehAtual = periodo.meses.includes(mesHoje);
  const anterior = periodoAnterior(periodo);
  const fim = ehAtual ? hoje : periodo.fim;
  // Período em andamento: compara com os mesmos dias do anterior
  const fimAnterior = ehAtual ? deslocarData(hoje, -tamanhoEmMeses(periodo)) : anterior.fim;
  const entre = (a: string, b: string) => d.dias.filter((x) => x.dia >= a && x.dia <= b);

  const dias = entre(periodo.inicio, fim);
  const atual = somar(dias);
  const antes = somar(entre(anterior.inicio, fimAnterior));
  const usuarios = d.periodos.find((p) => p.chave === periodo.chave) ?? null;
  const usuariosAntes = d.periodos.find((p) => p.chave === anterior.chave) ?? null;

  const gastoMensal = (meses: string[]) => meses.map((m): [string, number] => [m, d.gastoMes[m] ?? 0]);
  const gastoAntes = ehAtual
    ? Object.entries(d.gastoDia).filter(([dia]) => dia >= anterior.inicio && dia <= fimAnterior)
    : gastoMensal(anterior.meses);
  const custo = {
    geral: cpsGeral(gastoMensal(periodo.meses), atual.sessoes, d.impostoMeta),
    geralAntes: cpsGeral(gastoAntes, antes.sessoes, d.impostoMeta),
    midia: cpsMidia(d, periodo.meses),
    // Sessões de anúncio só existem por mês: compara com o período anterior inteiro
    midiaAntes: cpsMidia(d, anterior.meses),
  };

  const falhas = falhasDeMedicao(d.dias, hoje);
  const ontem = d.dias.findLast((x) => x.dia < hoje)?.dia;
  const falhou = (dia: string) => falhas.some((f) => dia >= f.desde && (dia <= f.ate || f.ate === ontem));
  const pedidosEm = (a: string, b: string, usar: (dia: string) => boolean = () => true) =>
    Object.entries(d.pedidos).reduce((s, [dia, n]) => (dia >= a && dia <= b && usar(dia) ? s + n : s), 0);
  const pedidosLoja = pedidosEm(periodo.inicio, fim);

  // Avisa a falha que ainda não acabou e as que caem dentro do período escolhido
  const avisos = falhas
    .filter((f) => f.ate === ontem || (f.desde <= fim && f.ate >= periodo.inicio))
    .map((f) => {
      const ate = f.ate === ontem ? hoje : f.ate;
      return { ...f, ate, aberta: f.ate === ontem, pedidos: pedidosEm(f.desde, ate), compras: somar(entre(f.desde, ate)).compras };
    });
  const diasMedidosLista = dias.filter((x) => !falhou(x.dia) && x.dia >= comDados[0].dia);
  const foraDaFalha = diasMedidosLista.length < dias.length && avisos.length
    ? { compras: somar(diasMedidosLista).compras, pedidos: pedidosEm(periodo.inicio, fim, (dia) => !falhou(dia)) }
    : null;
  // Nos dias sem medição houve gasto e quase nenhuma sessão, o que encarece o CPS
  const cpsSemFalha = foraDaFalha
    ? cpsGeral(
        Object.entries(d.gastoDia).filter(([dia]) => dia >= periodo.inicio && dia <= fim && !falhou(dia)),
        somar(diasMedidosLista).sessoes, d.impostoMeta,
      ).valor
    : null;
  // Hoje ainda está incompleto: só entra no ritmo de venda se for o único dia
  const diasMedidos = diasMedidosLista.filter((x) => x.dia < hoje).length || diasMedidosLista.length;

  // Por dia no mês; por mês nos períodos maiores
  const porDia = periodo.tipo === 'mes';
  const serie: PontoTrafego[] = porDia
    ? dias.map(({ dia, ...t }) => ({ ...t, rotulo: dia.slice(8), falhou: falhou(dia), dica: `${dia.slice(8)}/${dia.slice(5, 7)}` }))
    : periodo.meses.filter((m) => m <= mesHoje).map((m) => ({
        ...somar(dias.filter((x) => x.dia.startsWith(m))),
        usuarios: d.periodos.find((p) => p.chave === m)?.usuarios ?? null,
        rotulo: rotuloMesCurto(m),
        falhou: false,
        dica: rotuloMesCurto(m),
      }));

  // Ano a ano: mês → totais
  const porMes = new Map<string, DiaGa4[]>();
  for (const x of d.dias) {
    const m = x.dia.slice(0, 7);
    if (m < primeiroMes) continue;
    porMes.set(m, [...(porMes.get(m) ?? []), x]);
  }
  const historico = [...porMes].map(([mes, x]) => {
    const t = somar(x);
    return { mes, sessoes: t.sessoes, addCarrinho: t.addCarrinho, checkout: t.checkout, compras: t.compras, receita: t.receita };
  });

  const tab = (r: Recorte, ordem: Ordem = 'sessoes', max = 15) => agrupar(d.recortes, r, ordem, max);

  const cidades = tab('cidade', 'usuarios', Infinity);
  const canaisDoPeriodo = d.recortes.filter((l) => l.recorte === 'canal');
  const pagos = canaisDoPeriodo.filter((l) => new RegExp(CANAIS_PAGOS).test(l.valor));
  const total = (x: LinhaRecorte[]) => ({ sessoes: x.reduce((s, l) => s + l.sessoes, 0), compras: x.reduce((s, l) => s + l.compras, 0) });

  return {
    hoje, periodo, anterior, ehAtual, porDia,
    opcoes: opcoesDoSeletor(primeiroMes, mesHoje),
    equivalentes: equivalentesDe(periodo, ehAtual ? mesHoje : periodo.meses.at(-1)!),
    atual, antes, taxas: taxas(atual), taxasAntes: taxas(antes), custo, cpsSemFalha,
    usuarios, usuariosAntes, pedidosLoja, serie, historico,
    avisos, foraDaFalha, diasMedidos,
    pago: total(pagos),
    canais: tab('canal'), origens: tab('origem'), campanhas: tab('campanha'),
    paginas: tab('pagina', 'visualizacoes'), entradas: tab('entrada'),
    cidades: cidades.slice(0, 10), usuariosCidades: cidades.reduce((s, l) => s + l.usuarios, 0),
    pecas: tabelaPecas(tab('peca', 'visualizacoes', Infinity), diasMedidos),
  };
}

export type Analytics = NonNullable<ReturnType<typeof calcularAnalytics>>;
