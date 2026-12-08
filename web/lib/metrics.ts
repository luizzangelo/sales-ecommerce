import type { MetaDia, SalesData } from './data';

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

export function calcularPainel(
  dados: SalesData,
  mesParam?: string,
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
  const mesesDisponiveis = [...new Set([...mesesComDados, mesHoje])].sort().reverse().slice(0, 24);
  const mes = mesParam && /^\d{4}-\d{2}$/.test(mesParam) && mesParam <= mesHoje ? mesParam : mesHoje;
  const mesAnterior = somarMeses(mes, -1);

  // ateDia: limita o mês aos dias 1..ateDia (comparação justa com o mês em andamento)
  const resumoMes = (m: string, ateDia = 31) => {
    const dentro = (data: string) => data.startsWith(m) && Number(data.slice(8, 10)) <= ateDia;
    const ps = listaPedidos.filter((p) => p.mes === m && dentro(p.data));
    const faturamento = ps.reduce((s, p) => s + p.valorVenda, 0);
    const produtos = itens
      .filter((i) => dentro(i.data))
      .reduce((s, i) => s + i.quantidade, 0);
    return {
      faturamento,
      pedidos: ps.length,
      ticket: ps.length ? faturamento / ps.length : 0,
      produtos,
    };
  };
  const ehMesAtual = mes === mesHoje;
  const diaHoje = Number(hoje.slice(8, 10));
  const atual = resumoMes(mes);
  const anterior = resumoMes(mesAnterior, ehMesAtual ? diaHoje : 31);

  const kpis = (['faturamento', 'pedidos', 'ticket', 'produtos'] as const).map((k) => ({
    chave: k,
    valor: atual[k],
    anterior: anterior[k],
    delta: delta(atual[k], anterior[k]),
  }));

  // Série dos 12 meses que terminam no mês escolhido
  const serie = Array.from({ length: 12 }, (_, idx) => {
    const m = somarMeses(mes, idx - 11);
    const r = resumoMes(m);
    return { mes: m, rotulo: rotuloMesCurto(m), ...r };
  });

  const pedidosMes = listaPedidos.filter((p) => p.mes === mes);

  const agrupar = <T,>(lista: T[], chave: (x: T) => string, valor: (x: T) => number) => {
    const mapa = new Map<string, number>();
    for (const x of lista) mapa.set(chave(x), (mapa.get(chave(x)) ?? 0) + valor(x));
    return [...mapa.entries()]
      .map(([nome, v]) => ({ nome, valor: v }))
      .sort((a, b) => b.valor - a.valor);
  };

  const pagamentos = agrupar(pedidosMes, (p) => p.pagamento, (p) => p.valorVenda);
  const envios = agrupar(pedidosMes, (p) => p.envio, () => 1);
  const topProdutos = agrupar(
    itens.filter((i) => i.data.startsWith(mes)),
    (i) => i.produto ?? 'Sem nome',
    (i) => i.quantidade,
  ).slice(0, 5);

  // Melhores clientes nos 12 meses até o fim do mês escolhido
  const inicioJanela = somarMeses(mes, -11);
  const porCliente = new Map<
    string,
    { nome: string; total: number; compras: number; ultima: string }
  >();
  for (const p of listaPedidos) {
    if (p.mes < inicioJanela || p.mes > mes) continue;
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
  for (const n of dados.nascimentos) {
    const [a, m, d] = n.split('-').map(Number);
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

  const metaMes = metaDoMes(metas, mes);
  const ultimoDia = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
  const diaAtual = mes === mesHoje ? hd : ultimoDia;

  // Dia a dia do mês escolhido (até hoje, no mês em andamento)
  const porDia = new Map<string, { faturamento: number; pedidos: number }>();
  for (const p of pedidosMes) {
    const d = porDia.get(p.data.slice(0, 10)) ?? { faturamento: 0, pedidos: 0 };
    d.faturamento += p.valorVenda;
    d.pedidos += 1;
    porDia.set(p.data.slice(0, 10), d);
  }
  const diario = Array.from({ length: diaAtual }, (_, i) => {
    const dd = String(i + 1).padStart(2, '0');
    const data = `${mes}-${dd}`;
    const v = porDia.get(data) ?? { faturamento: 0, pedidos: 0 };
    const meta = metaDiaria[data];
    const gasto = meta?.gasto ?? 0;
    return {
      data,
      rotulo: `${dd}/${mes.slice(5, 7)}`,
      ...v,
      gasto,
      compras: meta?.compras ?? 0,
      roas: gasto > 0 ? v.faturamento / gasto : null,
    };
  });

  return {
    hoje,
    mes,
    mesAnterior,
    ehMesAtual,
    diaAtual,
    ultimoDia,
    mesesDisponiveis,
    kpis,
    serie,
    diario,
    pagamentos,
    envios,
    topProdutos,
    topClientes,
    meta: {
      ...metaMes,
      valor: atual.faturamento,
      pct: metaMes.alvo ? (atual.faturamento / metaMes.alvo) * 100 : 0,
      projecao: diaAtual ? (atual.faturamento / diaAtual) * ultimoDia : 0,
    },
    idades,
    totalIdades,
  };
}

export type Painel = ReturnType<typeof calcularPainel>;
