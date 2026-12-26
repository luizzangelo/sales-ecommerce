import { comImpostoMeta } from './imposto-meta';
import type { DadosFinanceiro, ItemFin, PecaEstoque, Premissas } from './financeiro-data';
import { SITUACOES_EXCLUIDAS, hojeSaoPaulo, rotuloMesCurto, somarMeses } from './metrics';
import { chaveProduto } from './numero';
import { equivalentesDe, lerPeriodo, opcoesDoSeletor, periodoAnterior } from './periodo';

export const LIMITE_MEI = 81000;

type Pedido = {
  numero: number;
  mes: string;
  dia: string;
  cliente: string;
  receita: number;
  total: number;
  envio: number;
  pagamento: string;
  envioNome: string;
  custoPecas: number;
};

type Linha = {
  receita: number;
  custoPecas: number;
  taxaPag: number;
  taxaLi: number;
  embalagem: number;
  motoboy: number;
  freteGratis: number;
  imposto: number;
  mc: number;
};

const ZERO: Linha = { receita: 0, custoPecas: 0, taxaPag: 0, taxaLi: 0, embalagem: 0, motoboy: 0, freteGratis: 0, imposto: 0, mc: 0 };

const diaNum = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 864e5;

function mediana(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Custo médio do sistema por peça (só valores > 0), para quem cai na regra 2. */
function custoDoItem(it: ItemFin, p: Premissas, override: number | undefined) {
  if (override != null) return override;
  if (it.custo != null && it.custo > 0) return it.custo * (1 + p.ajusteCusto / 100);
  return (it.preco || it.precoEfetivo) / (p.divisorSemCusto || 2);
}

function montarPedidos(d: DadosFinanceiro, p: Premissas) {
  const itens = d.itens.filter((i) => !SITUACOES_EXCLUIDAS.has(i.situacao ?? ''));
  const pedidos = new Map<number, Pedido>();
  for (const it of itens) {
    let ped = pedidos.get(it.pedido);
    if (!ped) {
      ped = {
        numero: it.pedido,
        mes: it.data.slice(0, 7),
        dia: it.data.slice(0, 10),
        cliente: it.cliente,
        receita: it.total - it.envio,
        total: it.total,
        envio: it.envio,
        pagamento: it.pagamento ?? '',
        envioNome: it.envioNome ?? '',
        custoPecas: 0,
      };
      pedidos.set(it.pedido, ped);
    }
    ped.custoPecas += it.qtd * custoDoItem(it, p, d.custosPeca[chaveProduto(it.produto)]);
  }
  return { itens, pedidos: [...pedidos.values()] };
}

function linhaDoPedido(o: Pedido, p: Premissas): Linha {
  const pct = /pix/i.test(o.pagamento) ? p.pix : /mercado\s*pago/i.test(o.pagamento) ? p.cartao : 0;
  const retirada = /retir/i.test(o.envioNome);
  const moto = /motoboy/i.test(o.envioNome);
  const l: Linha = {
    receita: o.receita,
    custoPecas: o.custoPecas,
    taxaPag: (o.total * pct) / 100,
    taxaLi: (o.total * p.li) / 100,
    embalagem: p.embalagem,
    motoboy: moto && o.envio > 0 ? p.motoboy : 0,
    freteGratis: !retirada && o.envioNome && o.envio === 0 ? p.freteGratis : 0,
    imposto: p.regime === 'simples' ? (o.receita * p.aliquotaSimples) / 100 : 0,
    mc: 0,
  };
  l.mc = l.receita - l.custoPecas - l.taxaPag - l.taxaLi - l.embalagem - l.motoboy - l.freteGratis - l.imposto;
  return l;
}

function somar(ls: Linha[]): Linha {
  const s = { ...ZERO };
  for (const l of ls) for (const k of Object.keys(s) as (keyof Linha)[]) s[k] += l[k];
  return s;
}

/** CPA máximo para um lucro de `lucro`% sobre a venda. */
const cpaPara = (mcPedido: number, ticket: number, lucro: number) => mcPedido - (ticket * lucro) / 100;

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function fimDoMes(mes: string, hoje: string) {
  if (mes === hoje.slice(0, 7)) return hoje;
  const [a, m] = mes.split('-').map(Number);
  const ult = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${mes}-${String(ult).padStart(2, '0')}`;
}

/**
 * Financeiro de um período: mês (2026-11), trimestre (2026-T4), semestre (2026-S2)
 * ou ano (2026). Custos fixos contam uma vez por mês do período.
 */
export function calcularFinanceiro(d: DadosFinanceiro, periodoParam?: string, premissas?: Premissas) {
  const p = premissas ?? d.premissas;
  const hoje = hojeSaoPaulo();
  const mesHoje = hoje.slice(0, 7);
  const { pedidos } = montarPedidos(d, p);

  const mesesComDados = [...new Set(pedidos.map((o) => o.mes))].sort();
  const opcoes = opcoesDoSeletor(mesesComDados[0] ?? mesHoje, mesHoje);
  const periodo = lerPeriodo(periodoParam, mesHoje);
  const ehAtual = periodo.meses.includes(mesHoje);
  // Último mês com dias já vividos (no período em andamento, o mês atual)
  const mes = ehAtual ? mesHoje : periodo.meses.at(-1)!;
  const mesesAtuais = periodo.meses.filter((m) => m <= mes);
  const anterior = periodoAnterior(periodo);
  const equivalentes = equivalentesDe(periodo, mes);
  const fim = fimDoMes(mes, hoje);

  const linhas = new Map<string, Linha[]>();
  for (const o of pedidos) {
    const arr = linhas.get(o.mes) ?? [];
    arr.push(linhaDoPedido(o, p));
    linhas.set(o.mes, arr);
  }
  const metaPorMes = new Map(d.meta.map((m) => [m.mes, m]));
  const fixos = d.fixos.reduce((s, f) => s + f.valor, 0);

  const resumo = (meses: string[]) => {
    const ls = meses.flatMap((m) => linhas.get(m) ?? []);
    const s = somar(ls);
    const n = ls.length;
    const metas = meses.map((m) => metaPorMes.get(m)).filter((x) => x != null);
    const somaOuNulo = (vs: (number | null)[]) => (vs.some((v) => v != null) ? vs.reduce<number>((t, v) => t + (v ?? 0), 0) : null);
    const meta = metas.length
      ? {
          gasto: metas.reduce((t, x) => t + comImpostoMeta(x.gasto, x.mes, p.impostoMeta), 0),
          gastoSem: metas.reduce((t, x) => t + x.gasto, 0),
          compras: somaOuNulo(metas.map((x) => x.compras)),
          valor: somaOuNulo(metas.map((x) => x.valor)),
        }
      : null;
    // `gasto` inclui o imposto da Meta; `gastoSem` é o valor do Gerenciador de Anúncios
    const gasto = meta?.gasto ?? 0;
    const gastoSem = meta?.gastoSem ?? 0;
    const ticket = n ? s.receita / n : 0;
    const mcPedido = n ? s.mc / n : 0;
    return {
      n,
      s,
      ticket,
      mcPedido,
      mcPct: s.receita ? (s.mc / s.receita) * 100 : 0,
      gasto,
      gastoSem,
      compras: meta?.compras ?? null,
      valor: meta?.valor ?? null,
      meses: meses.length,
      lucro: s.mc - fixos * meses.length - gasto,
      lucroSem: s.mc - fixos * meses.length - gastoSem,
      motoboyPct: n ? (ls.filter((l) => l.motoboy > 0).length / n) * 100 : 0,
      freteGratisN: ls.filter((l) => l.freteGratis > 0).length,
    };
  };

  const atual = resumo(mesesAtuais);
  const ant = resumo(anterior.meses);

  // Empate e alvos
  const empateCpa = atual.mcPedido;
  const empateRoas = empateCpa > 0 ? atual.ticket / empateCpa : null;
  const alvoDe = (lucro: number) => {
    const cpa = cpaPara(atual.mcPedido, atual.ticket, lucro);
    return { lucro, cpa, roas: cpa > 0 ? atual.ticket / cpa : null };
  };
  const niveis = [...new Set([10, 15, 20, p.lucroDesejado])].sort((a, b) => a - b);
  const alvos = [
    { nome: 'Empate (lucro zero)', lucro: 0, cpa: empateCpa, roas: empateRoas, seu: false },
    ...niveis.map((l) => ({ nome: `Lucro de ${l.toLocaleString('pt-BR')}%`, ...alvoDe(l), seu: l === p.lucroDesejado })),
  ];
  const alvo = alvoDe(p.lucroDesejado);

  const cpaMeta = atual.gasto && atual.compras ? atual.gasto / atual.compras : null;
  const roasMeta = atual.gasto ? (atual.valor ?? 0) / atual.gasto : null;
  const cpaMetaSem = atual.gastoSem && atual.compras ? atual.gastoSem / atual.compras : null;
  const roasMetaSem = atual.gastoSem ? (atual.valor ?? 0) / atual.gastoSem : null;
  const lucroCpa = cpaMeta != null && atual.ticket ? ((atual.mcPedido - cpaMeta) / atual.ticket) * 100 : null;

  // Para onde vai cada venda (média por pedido)
  const n = atual.n || 1;
  const pctT = (v: number) => (atual.s.receita ? (v / atual.s.receita) * 100 : 0);
  const custos = [
    { nome: 'Custo das peças', valor: atual.s.custoPecas / n, pct: pctT(atual.s.custoPecas) },
    { nome: `Taxa de pagamento (Pix ${fmtN(p.pix)}% · cartão ${fmtN(p.cartao)}%)`, valor: atual.s.taxaPag / n, pct: pctT(atual.s.taxaPag) },
    { nome: `Loja Integrada (${fmtN(p.li)}%)`, valor: atual.s.taxaLi / n, pct: pctT(atual.s.taxaLi) },
    { nome: 'Embalagem e brinde', valor: atual.s.embalagem / n, pct: pctT(atual.s.embalagem) },
    {
      nome: `Ajuda no motoboy (R$ ${fmtN(p.motoboy)} em ${Math.round(atual.motoboyPct)}% dos pedidos)`,
      valor: atual.s.motoboy / n,
      pct: pctT(atual.s.motoboy),
    },
    {
      nome: `Frete grátis pago pela loja (${atual.freteGratisN} ${atual.freteGratisN === 1 ? 'pedido' : 'pedidos'})`,
      valor: atual.s.freteGratis / n,
      pct: pctT(atual.s.freteGratis),
    },
    ...(p.regime === 'simples'
      ? [{ nome: `Simples Nacional (${fmtN(p.aliquotaSimples)}%)`, valor: atual.s.imposto / n, pct: pctT(atual.s.imposto) }]
      : []),
  ];

  // Régua do CPA
  const a20 = Math.max(cpaPara(atual.mcPedido, atual.ticket, 20), 0);
  const a10 = Math.max(cpaPara(atual.mcPedido, atual.ticket, 10), 0);
  const reguaMax = Math.max(empateCpa * 1.4, (cpaMeta ?? 0) * 1.15, 1);
  const regua = {
    max: reguaMax,
    a20: (a20 / reguaMax) * 100,
    a10: (a10 / reguaMax) * 100,
    empate: (Math.max(empateCpa, 0) / reguaMax) * 100,
    marca: cpaMeta != null ? Math.min((cpaMeta / reguaMax) * 100, 100) : null,
  };

  const fixosPeriodo = fixos * mesesAtuais.length;
  const pedidosPara = (gasto: number) => (atual.mcPedido > 0 ? Math.ceil((fixosPeriodo + gasto) / atual.mcPedido) : null);
  const pedidosEmpate = pedidosPara(atual.gasto);
  const pedidosEmpateSem = pedidosPara(atual.gastoSem);

  // Série de 12 meses
  const primeiraCompra = new Map<string, string>();
  for (const o of [...pedidos].sort((a, b) => a.dia.localeCompare(b.dia))) {
    if (!primeiraCompra.has(o.cliente)) primeiraCompra.set(o.cliente, o.dia);
  }
  const novasPorMes = new Map<string, number>();
  for (const dia of primeiraCompra.values()) {
    const m = dia.slice(0, 7);
    novasPorMes.set(m, (novasPorMes.get(m) ?? 0) + 1);
  }
  const serie = Array.from({ length: 12 }, (_, i) => {
    const m = somarMeses(mes, i - 11);
    const meta = metaPorMes.get(m);
    const gastoSem = meta?.gasto ?? 0;
    const gasto = comImpostoMeta(gastoSem, m, p.impostoMeta);
    const novas = novasPorMes.get(m) ?? 0;
    return {
      mes: m,
      rotulo: rotuloMesCurto(m),
      gasto,
      gastoSem,
      roas: gasto ? (meta?.valor ?? 0) / gasto : null,
      roasSem: gastoSem ? (meta?.valor ?? 0) / gastoSem : null,
      cac: gasto && novas ? gasto / novas : null,
      cacSem: gastoSem && novas ? gastoSem / novas : null,
      novas,
    };
  });
  const semAnuncio = serie.filter((s) => !s.gasto).map((s) => s.rotulo);

  // Clientes novas no período escolhido: por dia (mês) ou por mês (trimestre, semestre, ano)
  const novasPorDia = new Map<string, number>();
  for (const dia of primeiraCompra.values()) novasPorDia.set(dia, (novasPorDia.get(dia) ?? 0) + 1);
  const novasPor: 'dia' | 'mes' = periodo.tipo === 'mes' ? 'dia' : 'mes';
  const novasSerie =
    novasPor === 'dia'
      ? Array.from({ length: Number(fim.slice(8, 10)) }, (_, i) => {
          const dia = `${mes}-${String(i + 1).padStart(2, '0')}`;
          const semana = DIAS_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()];
          return { rotulo: String(i + 1), dica: `${semana}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`, valor: novasPorDia.get(dia) ?? 0 };
        })
      : mesesAtuais.map((m) => ({ rotulo: rotuloMesCurto(m), dica: rotuloMesCurto(m), valor: novasPorMes.get(m) ?? 0 }));
  const novasTotal = novasSerie.reduce((s, x) => s + x.valor, 0);
  const novasAntes = anterior.meses.reduce((s, m) => s + (novasPorMes.get(m) ?? 0), 0);

  // Margem dos últimos 12 meses (base do LTV)
  const doze = new Set(serie.map((s) => s.mes));
  const soma12 = somar(pedidos.filter((o) => doze.has(o.mes)).map((o) => linhaDoPedido(o, p)));
  const mcPct12 = soma12.receita ? (soma12.mc / soma12.receita) * 100 : 0;

  // LTV e recompra (clientes com 1ª compra até o fim do mês escolhido)
  const fimN = diaNum(fim);
  const porCliente = new Map<string, Pedido[]>();
  for (const o of pedidos) {
    if (o.dia > fim) continue;
    const arr = porCliente.get(o.cliente) ?? [];
    arr.push(o);
    porCliente.set(o.cliente, arr);
  }
  const ltv = [0, 90, 180, 365].map((janela) => {
    let clientes = 0, gasto = 0, peds = 0, voltaram = 0;
    for (const [c, ps] of porCliente) {
      const ini = primeiraCompra.get(c)!;
      const iniN = diaNum(ini);
      if (iniN > fimN - janela) continue;
      const dentro = ps.filter((o) => diaNum(o.dia) - iniN <= janela);
      clientes += 1;
      gasto += dentro.reduce((s, o) => s + o.receita, 0);
      peds += dentro.length;
      if (janela && dentro.length >= 2) voltaram += 1;
    }
    const g = clientes ? gasto / clientes : 0;
    return {
      janela: janela === 0 ? '1ª compra' : janela === 365 ? '1 ano' : `${janela} dias`,
      clientes,
      gasto: g,
      pedidos: clientes ? peds / clientes : 0,
      volta: janela && clientes ? (voltaram / clientes) * 100 : null,
      cpa: (g * mcPct12) / 100,
    };
  });
  const contagem = [0, 0, 0, 0];
  for (const ps of porCliente.values()) contagem[Math.min(ps.length, 4) - 1] += 1;
  const totalClientes = contagem.reduce((s, v) => s + v, 0);
  const recompra = [
    { nome: '1 compra', valor: contagem[0] },
    { nome: '2 compras', valor: contagem[1] },
    { nome: '3 compras', valor: contagem[2] },
    { nome: '4 ou mais', valor: contagem[3] },
  ];

  // Limite do MEI (ano do mês escolhido, até o fim dele)
  const ano = mes.slice(0, 4);
  const faturamentoAno = pedidos
    .filter((o) => o.dia.startsWith(ano) && o.dia <= fim)
    .reduce((s, o) => s + o.receita, 0);

  return {
    hoje,
    periodo,
    anterior,
    ehAtual,
    /** Último mês do período com dias já vividos */
    mes,
    opcoes,
    equivalentes,
    premissas: p,
    fixosLista: d.fixos,
    fixos,
    fixosPeriodo,
    atual,
    ant,
    empateCpa,
    empateRoas,
    alvo,
    alvos,
    cpaMeta,
    cpaMetaSem,
    roasMeta,
    roasMetaSem,
    /** Quanto o gasto com imposto é maior que o do Gerenciador (1 = sem imposto no período) */
    fatorImposto: comImpostoMeta(1, mes, p.impostoMeta),
    lucroCpa,
    custos,
    regua,
    pedidosEmpate,
    pedidosEmpateSem,
    serie,
    semAnuncio,
    novasPor,
    novasSerie,
    novasTotal,
    novasAntes,
    mcPct12,
    ltv,
    recompra,
    totalClientes,
    pctVoltam: totalClientes ? ((totalClientes - contagem[0]) / totalClientes) * 100 : 0,
    mei: { ano, faturamento: faturamentoAno, limite: LIMITE_MEI },
  };
}

export type Financeiro = ReturnType<typeof calcularFinanceiro>;

function fmtN(v: number) {
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

// ---------------------------------------------------------------------------
// Custos das peças
// ---------------------------------------------------------------------------

export type Situacao = 'corrigido' | 'sem-custo' | 'suspeita' | 'margem-baixa' | 'custo-mudou' | 'ok';

export function calcularCustos(d: DadosFinanceiro, mesParam?: string) {
  const p = d.premissas;
  const hoje = hojeSaoPaulo();
  const mesHoje = hoje.slice(0, 7);
  const mes = mesParam && /^\d{4}-\d{2}$/.test(mesParam) && mesParam <= mesHoje ? mesParam : mesHoje;
  const inicio = somarMeses(mes, -11);
  const { itens, pedidos } = montarPedidos(d, p);
  const janela = itens.filter((i) => {
    const m = i.data.slice(0, 7);
    return m >= inicio && m <= mes;
  });

  const grupos = new Map<
    string,
    { nome: string; ultima: string; pecas: number; receita: number; precos: number[]; custos: number[] }
  >();
  for (const it of janela) {
    const k = chaveProduto(it.produto);
    const g = grupos.get(k) ?? { nome: it.produto, ultima: '', pecas: 0, receita: 0, precos: [], custos: [] };
    g.pecas += it.qtd;
    g.receita += it.qtd * it.precoEfetivo;
    if (it.preco > 0) g.precos.push(it.preco);
    if (it.custo != null && it.custo > 0) g.custos.push(it.custo);
    if (it.data > g.ultima) {
      g.ultima = it.data;
      g.nome = it.produto.trim();
    }
    grupos.set(k, g);
  }

  const totalReceita = [...grupos.values()].reduce((s, g) => s + g.receita, 0);
  const linhas = [...grupos.entries()]
    .map(([chave, g]) => {
      const preco = mediana(g.precos);
      const custoSistema = mediana(g.custos);
      const semCusto = !g.custos.length;
      const markup = custoSistema > 0 ? preco / custoSistema : null;
      const minC = g.custos.length ? Math.min(...g.custos) : 0;
      const maxC = g.custos.length ? Math.max(...g.custos) : 0;
      const real = d.custosPeca[chave];
      const base = semCusto ? preco / (p.divisorSemCusto || 2) : custoSistema * (1 + p.ajusteCusto / 100);
      const usado = real ?? base;
      const flags = {
        semCusto,
        suspeita: markup != null && markup >= p.markupSuspeito,
        baixa: markup != null && markup < 1.5,
        mudou: g.custos.length > 0 && maxC - minC > 0.009,
      };
      const situacao: Situacao =
        real != null ? 'corrigido'
          : flags.semCusto ? 'sem-custo'
          : flags.suspeita ? 'suspeita'
          : flags.baixa ? 'margem-baixa'
          : flags.mudou ? 'custo-mudou'
          : 'ok';
      return {
        chave,
        nome: g.nome,
        pecas: g.pecas,
        receita: g.receita,
        preco,
        custoSistema,
        minC,
        maxC,
        markup,
        real: real ?? null,
        base,
        margem: preco ? ((preco - usado) / preco) * 100 : null,
        situacao,
        revisar: real == null && (flags.semCusto || flags.suspeita),
        flags,
        url: d.links[chave] ?? `https://www.usenano.com.br/buscar?q=${encodeURIComponent(g.nome)}`,
        linkDireto: chave in d.links,
      };
    })
    .sort((a, b) => b.receita - a.receita);

  let acum = 0, n50 = 0, n80 = 0;
  for (const l of linhas) {
    acum += l.receita;
    if (!n50 && acum >= totalReceita * 0.5) n50 = linhas.indexOf(l) + 1;
    if (!n80 && acum >= totalReceita * 0.8) n80 = linhas.indexOf(l) + 1;
  }
  const revisar = linhas.filter((l) => l.revisar);
  const receitaRevisar = revisar.reduce((s, l) => s + l.receita, 0);

  const pedidos12 = pedidos.filter((o) => o.mes >= inicio && o.mes <= mes);
  const rec12 = pedidos12.reduce((s, o) => s + o.receita, 0);
  const cus12 = pedidos12.reduce((s, o) => s + o.custoPecas, 0);

  // Efeito do ajuste geral no mês escolhido
  const ajusteExemplo = p.ajusteCusto || 10;
  const semAjuste = calcularFinanceiro(d, mes, { ...p, ajusteCusto: 0 });
  const comAjuste = calcularFinanceiro(d, mes, { ...p, ajusteCusto: ajusteExemplo });
  const margemBruta = (f: Financeiro) => (f.atual.s.receita ? ((f.atual.s.receita - f.atual.s.custoPecas) / f.atual.s.receita) * 100 : 0);

  return {
    mes,
    inicio,
    premissas: p,
    linhas,
    totalProdutos: linhas.length,
    n50,
    n80,
    revisarN: revisar.length,
    receitaRevisar,
    pctRevisar: totalReceita ? (receitaRevisar / totalReceita) * 100 : 0,
    margemBruta12: rec12 ? ((rec12 - cus12) / rec12) * 100 : 0,
    contagens: {
      todas: linhas.length,
      revisar: revisar.length,
      semCusto: linhas.filter((l) => l.flags.semCusto && l.real == null).length,
      mudou: linhas.filter((l) => l.flags.mudou).length,
      baixa: linhas.filter((l) => l.flags.baixa).length,
      corrigidos: linhas.filter((l) => l.real != null).length,
      suspeita: linhas.filter((l) => l.flags.suspeita && l.real == null).length,
    },
    efeitoAjuste: {
      pct: ajusteExemplo,
      aplicado: p.ajusteCusto !== 0,
      margemSem: margemBruta(semAjuste),
      margemCom: margemBruta(comAjuste),
      empateSem: semAjuste.empateCpa,
      empateCom: comAjuste.empateCpa,
    },
  };
}

export type Custos = ReturnType<typeof calcularCustos>;

export type SituacaoEstoque = 'esgotada' | 'acabando' | 'ok';

/** Dias de vendas usados para medir o ritmo de saída de cada peça. */
export const DIAS_RITMO = 90;

/**
 * Estoque das peças ativas na ordem da tabela de custos (faturamento dos 12 meses
 * até `mes`). "Dura" = estoque ÷ ritmo de vendas dos últimos 90 dias.
 */
export function calcularEstoque(d: DadosFinanceiro, pecas: PecaEstoque[], mes: string) {
  const hoje = hojeSaoPaulo();
  const inicio = somarMeses(mes, -11);
  const desde = new Date(Date.parse(`${hoje}T00:00:00Z`) - DIAS_RITMO * 864e5).toISOString().slice(0, 10);

  const vendas = new Map<string, { receita: number; pecas: number; recentes: number }>();
  for (const it of d.itens) {
    if (SITUACOES_EXCLUIDAS.has(it.situacao ?? '')) continue;
    const k = chaveProduto(it.produto);
    const v = vendas.get(k) ?? { receita: 0, pecas: 0, recentes: 0 };
    const m = it.data.slice(0, 7);
    if (m >= inicio && m <= mes) {
      v.receita += it.qtd * it.precoEfetivo;
      v.pecas += it.qtd;
    }
    if (it.data.slice(0, 10) > desde) v.recentes += it.qtd;
    vendas.set(k, v);
  }

  const linhas = pecas
    .map((p) => {
      const v = vendas.get(chaveProduto(p.nome)) ?? { receita: 0, pecas: 0, recentes: 0 };
      const estoque = p.variacoes.reduce((s, x) => s + x.disponivel, 0);
      const ritmo = v.recentes / DIAS_RITMO;
      const dias = estoque > 0 && ritmo > 0 ? Math.round(estoque / ritmo) : null;
      const situacao: SituacaoEstoque =
        estoque === 0 ? 'esgotada' : estoque <= 2 || (dias != null && dias < 30) ? 'acabando' : 'ok';
      return {
        id: p.id,
        nome: p.nome,
        url: p.url ?? `https://www.usenano.com.br/buscar?q=${encodeURIComponent(p.nome)}`,
        imagem: p.imagem,
        receita: v.receita,
        vendidas12: v.pecas,
        vendidas90: v.recentes,
        estoque,
        dias,
        situacao,
        variacoes: p.variacoes,
      };
    })
    .sort((a, b) => b.receita - a.receita || b.estoque - a.estoque || a.nome.localeCompare(b.nome, 'pt-BR'));

  const itens = pecas.flatMap((p) => p.variacoes);
  const conta = (s: SituacaoEstoque) => linhas.filter((l) => l.situacao === s).length;
  return {
    linhas,
    diasRitmo: DIAS_RITMO,
    unidades: linhas.reduce((s, l) => s + l.estoque, 0),
    /** Faturamento se vender todo o estoque pelo preço atual do site */
    valor: itens.reduce((s, x) => s + x.disponivel * (x.preco ?? 0), 0),
    unidadesSemPreco: itens.reduce((s, x) => s + (x.preco == null ? x.disponivel : 0), 0),
    contagens: { todas: linhas.length, esgotada: conta('esgotada'), acabando: conta('acabando'), ok: conta('ok') },
  };
}

export type Estoque = ReturnType<typeof calcularEstoque>;
export type LinhaEstoque = Estoque['linhas'][number];
