import type { MetaDia, SalesData } from './data';
import {
  TIPOS,
  deslocarData,
  lerPeriodo,
  listarPeriodos,
  periodoAnterior,
  periodoQueContem,
  rotuloOpcao,
  tamanhoEmMeses,
  type TipoPeriodo,
} from './periodo';

/** Mesmas situações que o dashboard Streamlit descartava. */
export const SITUACOES_EXCLUIDAS = new Set(['Pedido Cancelado', 'Pagamento devolvido']);

export const META_MENSAL = Number(process.env.META_MENSAL ?? 10000);

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function somarMeses(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function rotuloMesCurto(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES[m - 1]}/${String(a).slice(2)}`;
}

export function rotuloMesLongo(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  return `${MESES_LONGOS[m - 1]} de ${a}`;
}

export function nomeMes(mes: string) {
  return MESES_LONGOS[Number(mes.split('-')[1]) - 1];
}

function delta(atual: number, anterior: number): number | null {
  if (!anterior) return null;
  return ((atual - anterior) / anterior) * 100;
}

function normalizarPagamento(nome: string | null) {
  if (!nome) return 'Não informado';
  return nome === 'MercadoPago V1' ? 'Mercado Pago' : nome;
}

function faixaEtaria(idade: number) {
  if (idade < 18) return 'Até 17';
  if (idade <= 23) return '18 a 23';
  if (idade <= 29) return '24 a 29';
  if (idade <= 35) return '30 a 35';
  if (idade <= 45) return '36 a 45';
  return '46 ou mais';
}
const ORDEM_FAIXAS = ['Até 17', '18 a 23', '24 a 29', '30 a 35', '36 a 45', '46 ou mais'];

type Pedido = {
  numero: number;
  mes: string;
  data: string;
  valorVenda: number;
  pagamento: string;
  envio: string;
  cliente: string;
  nome: string;
};

/**
 * Meta do mês: a que foi digitada para ele; se não houver, a última meta
 * definida antes dele; se nunca houve, a meta padrão (META_MENSAL).
 */
function metaDoMes(metas: Record<string, number>, mes: string) {
  if (metas[mes]) return { alvo: metas[mes], herdadaDe: null as string | null, definida: true };
  const anterior = Object.keys(metas).filter((m) => m < mes).sort().at(-1);
  if (anterior) return { alvo: metas[anterior], herdadaDe: anterior, definida: false };
  return { alvo: META_MENSAL, herdadaDe: null as string | null, definida: false };
}

export type Granularidade = 'dia' | 'semana' | 'mes';

export type PontoEvolucao = {
  data: string;
  rotulo: string;
  /** Cabeçalho do tooltip: '03/12' · 'Semana de 06/10 a 12/10' · 'novembro de 2026' */
  dica: string;
  faturamento: number;
  pedidos: number;
  gasto: number;
  compras: number;
  roas: number | null;
};

const ddmm = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

/** Soma dias corridos a uma data 'YYYY-MM-DD'. */
function somarDias(data: string, n: number) {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diasEntre(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
}

export function calcularPainel(
  dados: SalesData,
  periodoParam?: string,
  metas: Record<string, number> = {},
  metaDiaria: Record<string, MetaDia> = {},
) {
  const hoje = hojeSaoPaulo();
  const mesHoje = hoje.slice(0, 7);

  const itens = dados.itens.filter((i) => !SITUACOES_EXCLUIDAS.has(i.situacao ?? ''));

  // Um registro por pedido (fato_vendas tem uma linha por item)
  const pedidos = new Map<number, Pedido>();
  for (const i of itens) {
    if (pedidos.has(i.pedido)) continue;
    pedidos.set(i.pedido, {
      numero: i.pedido,
      mes: i.data.slice(0, 7),
      data: i.data,
      valorVenda: i.valorTotal - i.valorEnvio,
      pagamento: normalizarPagamento(i.pagamento),
      envio: i.envio ?? 'Não informado',
      cliente: i.cliente,
      nome: i.nome ?? '—',
    });
  }
  const listaPedidos = [...pedidos.values()];

  const mesesComDados = [...new Set(listaPedidos.map((p) => p.mes))].sort();
  const primeiroMes = mesesComDados[0] ?? mesHoje;
  const opcoes = Object.fromEntries(
    TIPOS.map((t) => [
      t.valor,
      listarPeriodos(t.valor, primeiroMes, mesHoje).map((x) => ({
        valor: x.chave,
        rotulo: rotuloOpcao(x, x.meses.includes(mesHoje)),
      })),
    ]),
  ) as Record<TipoPeriodo, { valor: string; rotulo: string }[]>;

  const periodo = lerPeriodo(periodoParam, mesHoje);
  const ehAtual = periodo.meses.includes(mesHoje);
  // Último mês com dias já vividos (no período em andamento, o mês atual)
  const ultimoMes = ehAtual ? mesHoje : periodo.meses.at(-1)!;
  const corte = ehAtual ? hoje : periodo.fim;

  // Comparação justa: período anterior até a mesma data relativa
  const anterior = periodoAnterior(periodo);
  const n = tamanhoEmMeses(periodo);
  const corteAnterior = ehAtual ? deslocarData(hoje, -n) : anterior.fim;

  // Período equivalente nos outros tipos (para trocar o tipo no seletor)
  const equivalentes = Object.fromEntries(
    TIPOS.map((t) => [t.valor, t.valor === periodo.tipo ? periodo.chave : periodoQueContem(t.valor, ultimoMes).chave]),
  ) as Record<TipoPeriodo, string>;

  const dentro = (data: string, ini: string, fim: string) => {
    const d = data.slice(0, 10);
    return d >= ini && d <= fim;
  };
  const resumo = (ini: string, fim: string) => {
    const ps = listaPedidos.filter((p) => dentro(p.data, ini, fim));
    const faturamento = ps.reduce((s, p) => s + p.valorVenda, 0);
    const produtos = itens.filter((i) => dentro(i.data, ini, fim)).reduce((s, i) => s + i.quantidade, 0);
    return { faturamento, pedidos: ps.length, ticket: ps.length ? faturamento / ps.length : 0, produtos };
  };
  const resumoMes = (m: string) => resumo(`${m}-01`, `${m}-31`);

  const atual = resumo(periodo.inicio, corte);
  const antes = resumo(anterior.inicio, corteAnterior);

  const kpis = (['faturamento', 'pedidos', 'ticket', 'produtos'] as const).map((k) => ({
    chave: k,
    valor: atual[k],
    anterior: antes[k],
    delta: delta(atual[k], antes[k]),
  }));

  // Série dos 12 meses que terminam no último mês do período
  const serie = Array.from({ length: 12 }, (_, idx) => {
    const m = somarMeses(ultimoMes, idx - 11);
    return { mes: m, rotulo: rotuloMesCurto(m), destaque: periodo.meses.includes(m), ...resumoMes(m) };
  });

  const pedidosPeriodo = listaPedidos.filter((p) => dentro(p.data, periodo.inicio, corte));

  const agrupar = <T,>(lista: T[], chave: (x: T) => string, valor: (x: T) => number) => {
    const mapa = new Map<string, number>();
    for (const x of lista) mapa.set(chave(x), (mapa.get(chave(x)) ?? 0) + valor(x));
    return [...mapa.entries()]
      .map(([nome, v]) => ({ nome, valor: v }))
      .sort((a, b) => b.valor - a.valor);
  };

  const pagamentos = agrupar(pedidosPeriodo, (p) => p.pagamento, (p) => p.valorVenda);
  const envios = agrupar(pedidosPeriodo, (p) => p.envio, () => 1);
  const topProdutos = agrupar(
    itens.filter((i) => dentro(i.data, periodo.inicio, corte)),
    (i) => i.produto ?? 'Sem nome',
    (i) => i.quantidade,
  ).slice(0, 5);

  // Melhores clientes: 12 meses até o fim do período (ou o período todo, se maior)
  const inicioJanela = [periodo.meses[0], somarMeses(ultimoMes, -11)].sort()[0];
  const porCliente = new Map<string, { nome: string; total: number; compras: number; ultima: string }>();
  for (const p of listaPedidos) {
    if (p.mes < inicioJanela || p.mes > ultimoMes) continue;
    const c = porCliente.get(p.cliente) ?? { nome: p.nome, total: 0, compras: 0, ultima: '' };
    c.total += p.valorVenda;
    c.compras += 1;
    if (p.data > c.ultima) {
      c.ultima = p.data;
      c.nome = p.nome;
    }
    porCliente.set(p.cliente, c);
  }
  const topClientes = [...porCliente.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, 10)
    .map((c) => ({ ...c, ticket: c.total / c.compras }));

  // Idade da base de clientes
  const [ha, hm, hd] = hoje.split('-').map(Number);

  const faixas = new Map<string, number>();
  for (const nasc of dados.nascimentos) {
    const [a, m, d] = nasc.split('-').map(Number);
    if (!a || a < 1900) continue;
    let idade = ha - a;
    if (hm < m || (hm === m && hd < d)) idade -= 1;
    if (idade < 0 || idade > 110) continue;
    const f = faixaEtaria(idade);
    faixas.set(f, (faixas.get(f) ?? 0) + 1);
  }
  const totalIdades = [...faixas.values()].reduce((s, v) => s + v, 0);
  const idades = ORDEM_FAIXAS.filter((f) => faixas.has(f)).map((f) => ({
    nome: f,
    valor: faixas.get(f)!,
    pct: totalIdades ? (faixas.get(f)! / totalIdades) * 100 : 0,
  }));

  // Meta: a do mês, ou a soma das metas dos meses do período
  const metasDosMeses = periodo.meses.map((m) => metaDoMes(metas, m));
  const metaMes = metasDosMeses[0];
  const alvo = metasDosMeses.reduce((s, x) => s + x.alvo, 0);
  const diasTotais = diasEntre(periodo.inicio, periodo.fim) + 1;
  const diasDecorridos = diasEntre(periodo.inicio, corte) + 1;

  // Evolução dentro do período: por dia (mês), semana (trimestre) ou mês (semestre e ano)
  const granularidade: Granularidade = periodo.tipo === 'mes' ? 'dia' : periodo.tipo === 'trimestre' ? 'semana' : 'mes';
  const porDia = new Map<string, { faturamento: number; pedidos: number }>();
  for (const p of pedidosPeriodo) {
    const d = porDia.get(p.data.slice(0, 10)) ?? { faturamento: 0, pedidos: 0 };
    d.faturamento += p.valorVenda;
    d.pedidos += 1;
    porDia.set(p.data.slice(0, 10), d);
  }
  const baldes = new Map<string, PontoEvolucao>();
  for (let dia = periodo.inicio; dia <= corte; dia = somarDias(dia, 1)) {
    let chave: string;
    let rotulo: string;
    let dica: string;
    if (granularidade === 'dia') {
      chave = dia;
      rotulo = ddmm(dia);
      dica = rotulo;
    } else if (granularidade === 'semana') {
      // Semanas de segunda a domingo, cortadas nas bordas do período
      const segunda = somarDias(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7));
      chave = segunda < periodo.inicio ? periodo.inicio : segunda;
      const domingo = somarDias(segunda, 6);
      const fimSemana = domingo > corte ? corte : domingo;
      rotulo = ddmm(chave);
      dica = `Semana de ${ddmm(chave)} a ${ddmm(fimSemana)}`;
    } else {
      chave = dia.slice(0, 7);
      rotulo = rotuloMesCurto(chave);
      dica = rotuloMesLongo(chave);
    }
    const b = baldes.get(chave) ?? { data: chave, rotulo, dica, faturamento: 0, pedidos: 0, gasto: 0, compras: 0, roas: null };
    const v = porDia.get(dia);
    const meta = metaDiaria[dia];
    if (v) {
      b.faturamento += v.faturamento;
      b.pedidos += v.pedidos;
    }
    if (meta) {
      b.gasto += meta.gasto;
      b.compras += meta.compras ?? 0;
    }
    if (granularidade === 'semana') b.dica = dica;
    baldes.set(chave, b);
  }
  const evolucao = [...baldes.values()].map((b) => ({ ...b, roas: b.gasto > 0 ? b.faturamento / b.gasto : null }));

  return {
    hoje,
    periodo,
    ehAtual,
    ultimoMes,
    corte,
    anterior,
    corteAnterior,
    opcoes,
    equivalentes,
    kpis,
    serie,
    granularidade,
    evolucao,
    pagamentos,
    envios,
    topProdutos,
    topClientes,
    inicioJanela,
    meta: {
      ...metaMes,
      alvo,
      meses: periodo.meses.length,
      valor: atual.faturamento,
      pct: alvo ? (atual.faturamento / alvo) * 100 : 0,
      projecao: diasDecorridos ? (atual.faturamento / diasDecorridos) * diasTotais : 0,
    },
    idades,
    totalIdades,
  };
}

export type Painel = ReturnType<typeof calcularPainel>;
