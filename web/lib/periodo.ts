/**
 * Períodos do seletor: mês, trimestre, semestre ou ano.
 * Na URL (?mes=…): 2026-11 · 2026-T4 · 2026-S2 · 2026
 */

export type TipoPeriodo = 'mes' | 'trimestre' | 'semestre' | 'ano';

export type Periodo = {
  tipo: TipoPeriodo;
  /** Como vai na URL */
  chave: string;
  /** Meses do período, em ordem ('YYYY-MM') */
  meses: string[];
  /** Primeiro dia 'YYYY-MM-DD' */
  inicio: string;
  /** Último dia 'YYYY-MM-DD' */
  fim: string;
};

export const TIPOS: { valor: TipoPeriodo; rotulo: string }[] = [
  { valor: 'mes', rotulo: 'Mês' },
  { valor: 'trimestre', rotulo: 'Trimestre' },
  { valor: 'semestre', rotulo: 'Semestre' },
  { valor: 'ano', rotulo: 'Ano' },
];

const TAMANHO: Record<TipoPeriodo, number> = { mes: 1, trimestre: 3, semestre: 6, ano: 12 };

const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const pad = (n: number) => String(n).padStart(2, '0');

function somar(mes: string, n: number) {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

export function ultimoDiaDoMes(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/** Período do tipo dado que começa no mês `inicio` (já alinhado). */
function montar(tipo: TipoPeriodo, inicio: string): Periodo {
  const n = TAMANHO[tipo];
  const meses = Array.from({ length: n }, (_, i) => somar(inicio, i));
  const [a, m] = inicio.split('-').map(Number);
  const ordem = Math.floor((m - 1) / n) + 1;
  const chave =
    tipo === 'mes' ? inicio : tipo === 'trimestre' ? `${a}-T${ordem}` : tipo === 'semestre' ? `${a}-S${ordem}` : `${a}`;
  const ultimo = meses[n - 1];
  return { tipo, chave, meses, inicio: `${inicio}-01`, fim: `${ultimo}-${pad(ultimoDiaDoMes(ultimo))}` };
}

/** Período do tipo dado que contém o mês. */
export function periodoQueContem(tipo: TipoPeriodo, mes: string): Periodo {
  const [a, m] = mes.split('-').map(Number);
  const n = TAMANHO[tipo];
  const mInicio = Math.floor((m - 1) / n) * n + 1;
  return montar(tipo, `${a}-${pad(mInicio)}`);
}

/** Lê o parâmetro da URL; inválido ou no futuro → mês atual. */
export function lerPeriodo(param: string | undefined, mesHoje: string): Periodo {
  const atual = montar('mes', mesHoje);
  if (!param) return atual;
  let p: Periodo | null = null;
  let r: RegExpMatchArray | null;
  if ((r = param.match(/^(\d{4})-(\d{2})$/)) && +r[2] >= 1 && +r[2] <= 12) p = montar('mes', param);
  else if ((r = param.match(/^(\d{4})-T([1-4])$/))) p = periodoQueContem('trimestre', `${r[1]}-${pad(+r[2] * 3)}`);
  else if ((r = param.match(/^(\d{4})-S([12])$/))) p = periodoQueContem('semestre', `${r[1]}-${pad(+r[2] * 6)}`);
  else if ((r = param.match(/^(\d{4})$/))) p = periodoQueContem('ano', `${r[1]}-01`);
  return p && p.meses[0] <= mesHoje ? p : atual;
}

export function periodoAnterior(p: Periodo): Periodo {
  return montar(p.tipo, somar(p.meses[0], -TAMANHO[p.tipo]));
}

/** Mesma data `n` meses antes (ou depois), presa ao último dia do mês. */
export function deslocarData(data: string, n: number) {
  const mes = somar(data.slice(0, 7), n);
  return `${mes}-${pad(Math.min(Number(data.slice(8, 10)), ultimoDiaDoMes(mes)))}`;
}

export function tamanhoEmMeses(p: Periodo) {
  return TAMANHO[p.tipo];
}

/** Todos os períodos do tipo, do mais recente ao mais antigo, entre dois meses. */
export function listarPeriodos(tipo: TipoPeriodo, primeiroMes: string, mesHoje: string): Periodo[] {
  const lista: Periodo[] = [];
  let p = periodoQueContem(tipo, mesHoje);
  while (p.meses[TAMANHO[tipo] - 1] >= primeiroMes) {
    lista.push(p);
    p = periodoAnterior(p);
  }
  return lista;
}

/** 'novembro de 2026' · '4º trimestre de 2026' · '2º semestre de 2026' · '2026' */
export function nomePeriodo(p: Periodo) {
  const [a, m] = p.meses[0].split('-').map(Number);
  const ordem = Math.floor((m - 1) / TAMANHO[p.tipo]) + 1;
  if (p.tipo === 'mes') return `${MESES_LONGOS[m - 1]} de ${a}`;
  if (p.tipo === 'trimestre') return `${ordem}º trimestre de ${a}`;
  if (p.tipo === 'semestre') return `${ordem}º semestre de ${a}`;
  return String(a);
}

/** Nome curto para títulos: 'novembro' · '4º trimestre de 2026' · '2026' */
export function nomeCurto(p: Periodo) {
  return p.tipo === 'mes' ? MESES_LONGOS[Number(p.meses[0].slice(5, 7)) - 1] : nomePeriodo(p);
}

/** Preposição + nome: 'de novembro' · 'do 4º trimestre de 2026' · 'de 2026' */
export function dePeriodo(p: Periodo) {
  return `${p.tipo === 'trimestre' || p.tipo === 'semestre' ? 'do' : 'de'} ${nomeCurto(p)}`;
}

/** Meses de início e fim: 'out–dez' */
export function faixaMeses(p: Periodo) {
  const ini = MESES[Number(p.meses[0].slice(5, 7)) - 1];
  const fim = MESES[Number(p.meses.at(-1)!.slice(5, 7)) - 1];
  return `${ini}–${fim}`;
}

/** Rótulo da opção no seletor. */
export function rotuloOpcao(p: Periodo, ehAtual: boolean) {
  const nome = p.tipo === 'trimestre' || p.tipo === 'semestre' ? `${nomePeriodo(p)} · ${faixaMeses(p)}` : nomePeriodo(p);
  const este = { mes: 'Este mês', trimestre: 'Este trimestre', semestre: 'Este semestre', ano: 'Este ano' }[p.tipo];
  return ehAtual ? `${este} · ${nome}` : nome;
}

/** 'a novembro' · 'ao 3º trimestre de 2026' · 'a 2025' */
export function aPeriodo(p: Periodo) {
  return `${p.tipo === 'trimestre' || p.tipo === 'semestre' ? 'ao' : 'a'} ${nomeCurto(p)}`;
}

export type OpcaoPeriodo = { valor: string; rotulo: string };

/** Listas do seletor (todos os períodos de cada tipo desde o primeiro mês com vendas). */
export function opcoesDoSeletor(primeiroMes: string, mesHoje: string) {
  return Object.fromEntries(
    TIPOS.map((t) => [
      t.valor,
      listarPeriodos(t.valor, primeiroMes, mesHoje).map((x) => ({
        valor: x.chave,
        rotulo: rotuloOpcao(x, x.meses.includes(mesHoje)),
      })),
    ]),
  ) as Record<TipoPeriodo, OpcaoPeriodo[]>;
}

/** Período de cada tipo que contém o escolhido (para trocar o tipo no seletor). */
export function equivalentesDe(p: Periodo, ultimoMes: string) {
  return Object.fromEntries(
    TIPOS.map((t) => [t.valor, t.valor === p.tipo ? p.chave : periodoQueContem(t.valor, ultimoMes).chave]),
  ) as Record<TipoPeriodo, string>;
}
