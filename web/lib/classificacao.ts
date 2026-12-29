import type { SalesData } from './data';
import { SITUACOES_EXCLUIDAS, hojeSaoPaulo } from './metrics';
import { CLASSES, MUDANCA, type Classificacao, type ClienteRfm, type NomeClasse } from './rfm';

const DIA = 864e5;
/** Cadastro genérico das vendas feitas por fora do site: junta muitas pessoas num CPF só. */
const CADASTRO_GENERICO = 'CLIENTE WPP';
const PARADAS: NomeClasse[] = ['Perdido', 'Hibernando', 'Em risco', 'Não pode perder'];

const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA);
const deslocarDias = (data: string, n: number) => new Date(Date.parse(data) + n * DIA).toISOString().slice(0, 10);
const notaRecencia = (dias: number) => (dias <= 15 ? 5 : dias <= 45 ? 4 : dias <= 90 ? 3 : dias <= 150 ? 2 : 1);
const notaFrequencia = (n: number) => (n >= 7 ? 5 : n >= 5 ? 4 : n >= 3 ? 3 : n);

/** Cada uma das 125 combinações de notas cai em exatamente uma classe. */
export function classificar(r: number, f: number, m: number): NomeClasse {
  const alto = m >= 4;
  if (r >= 4) {
    if (f === 1) return r === 5 ? 'Novos clientes' : 'Cliente promissor';
    if (f <= 3) return 'Fiéis em potencial';
    return f === 5 && alto ? 'Campeões' : 'Cliente fiel';
  }
  if (r === 3) {
    if (f >= 4) return 'Cliente fiel';
    return f === 3 || alto ? 'Precisa de atenção' : 'Prestes a dormir';
  }
  if (f === 5 && alto) return 'Não pode perder';
  if (f >= 3 || (f === 2 && alto)) return 'Em risco';
  return r === 1 && f === 1 ? 'Perdido' : 'Hibernando';
}

type Compra = { pedido: number; data: string; valor: number; nome: string | null };

/** Nome de verdade: tem letras e não é um CPF digitado no lugar do nome. */
const nomeValido = (n: string | null | undefined): n is string => !!n && /\p{L}{2}/u.test(n) && !/\d{4}/.test(n);

const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
/** "ANA maria DE souza" → "Ana Maria de Souza": cada cliente digita o nome de um jeito. */
const arrumarNome = (n: string) =>
  n
    .trim()
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .map((p, i) => (i && PARTICULAS.has(p) ? p : p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1)))
    .join(' ');

/** Classifica a base como ela estava no fim do dia `ate`. */
function foto(compras: Map<string, Compra[]>, ate: string) {
  const base = [...compras].flatMap(([cpf, todas]) => {
    const feitas = todas.filter((c) => c.data <= ate);
    if (!feitas.length) return [];
    const total = Math.round(feitas.reduce((s, c) => s + c.valor, 0) * 100) / 100;
    return [{ cpf, feitas, total }];
  });
  // A nota de valor divide a base em cinco partes de tamanho parecido
  const totais = base.map((c) => c.total).sort((a, b) => a - b);
  const limites = totais.length ? [0.2, 0.4, 0.6, 0.8].map((q) => totais[Math.floor(totais.length * q)]) : [];

  const clientes = new Map(
    base.map(({ cpf, feitas, total }) => {
      const r = notaRecencia(diasEntre(feitas.at(-1)!.data, ate));
      const f = notaFrequencia(feitas.length);
      const m = 1 + limites.filter((l) => total >= l).length;
      return [cpf, { feitas, total, r, rfm: `${r}${f}${m}`, classe: classificar(r, f, m) }] as const;
    }),
  );
  return { clientes, limites };
}

export function calcularClassificacao(dados: SalesData, hoje = hojeSaoPaulo()): Classificacao {
  const genericos = new Set(
    dados.itens.filter((i) => i.nome?.trim().toUpperCase() === CADASTRO_GENERICO).map((i) => i.cliente),
  );

  // Um registro por pedido (fato_vendas tem uma linha por item)
  const vistos = new Set<number>();
  const compras = new Map<string, Compra[]>();
  for (const i of dados.itens) {
    if (vistos.has(i.pedido) || genericos.has(i.cliente) || SITUACOES_EXCLUIDAS.has(i.situacao ?? '')) continue;
    vistos.add(i.pedido);
    const lista = compras.get(i.cliente) ?? [];
    lista.push({ pedido: i.pedido, data: i.data.slice(0, 10), valor: i.valorTotal - i.valorEnvio, nome: i.nome });
    compras.set(i.cliente, lista);
  }
  for (const lista of compras.values()) lista.sort((a, b) => (a.data === b.data ? a.pedido - b.pedido : a.data < b.data ? -1 : 1));

  const agora = foto(compras, hoje);
  const antes = foto(compras, deslocarDias(hoje, -30));

  const clientes = [...agora.clientes].map(([cpf, c]): ClienteRfm => {
    const a = antes.clientes.get(cpf);
    const perdida = c.r === 1 && a != null && a.r > 1;
    const voltou = a != null && PARADAS.includes(a.classe) && !PARADAS.includes(c.classe);
    const ultima = c.feitas.at(-1)!;
    const nome = arrumarNome([ultima.nome, dados.nomesCadastro[cpf]].find(nomeValido) ?? 'Sem nome');
    return [
      nome,
      c.feitas.length,
      c.total,
      c.feitas[0].data,
      ultima.data,
      c.rfm,
      CLASSES.findIndex((x) => x.nome === c.classe),
      perdida ? MUDANCA.perdida : voltou ? MUDANCA.voltou : MUDANCA.nenhuma,
      ultima.pedido,
    ];
  });

  const contagemAntes = CLASSES.map((x) => [...antes.clientes.values()].filter((c) => c.classe === x.nome).length);
  const inicio = clientes.reduce((min, c) => (c[3] < min ? c[3] : min), hoje);
  return { hoje, inicio, clientes, antes: contagemAntes, limitesValor: agora.limites };
}
