'use client';

import { useState } from 'react';
import { LinhasPorAno, MonthlyBars } from './Charts';
import type { Curva, LinhaPeca, LinhaTabela, PontoTrafego } from '@/lib/analytics';
import { inteiro, moeda, pct } from '@/lib/format';

const taxa = (a: number, b: number) => (b > 0 ? pct((a / b) * 100, a / b < 0.1 ? 2 : 1) : '—');

/** Segundos → '1min 05s' */
function tempo(s: number | null) {
  if (s == null) return '—';
  const t = Math.round(s);
  return t >= 60 ? `${Math.floor(t / 60)}min ${String(t % 60).padStart(2, '0')}s` : `${t}s`;
}

function Botoes<T extends string>({ opcoes, atual, mudar, rotulo }: { opcoes: { id: T; nome: string }[]; atual: T; mudar: (v: T) => void; rotulo: string }) {
  return (
    <div className="segmented" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === atual} onClick={() => mudar(o.id)}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}

/* ===== Gráfico por dia / por mês ===== */

type Metrica = {
  id: string;
  nome: string;
  cor: string;
  formato: 'inteiro' | 'decimal' | 'moeda';
  valor: (p: PontoTrafego) => number;
};

const METRICAS: Metrica[] = [
  { id: 'sessoes', nome: 'Sessões', cor: '#5f7bea', formato: 'inteiro', valor: (p) => p.sessoes },
  { id: 'usuarios', nome: 'Usuários', cor: '#2a9dbb', formato: 'inteiro', valor: (p) => p.usuarios ?? 0 },
  { id: 'visualizacoes', nome: 'Páginas vistas', cor: '#8b68df', formato: 'inteiro', valor: (p) => p.visualizacoes },
  { id: 'engajamento', nome: 'Taxa de engajamento (%)', cor: '#22a77c', formato: 'decimal', valor: (p) => (p.sessoes ? (p.engajadas / p.sessoes) * 100 : 0) },
  { id: 'carrinho', nome: 'Adições ao carrinho', cor: '#d69027', formato: 'inteiro', valor: (p) => p.addCarrinho },
  { id: 'checkout', nome: 'Checkouts iniciados', cor: '#db6c66', formato: 'inteiro', valor: (p) => p.checkout },
  { id: 'compras', nome: 'Compras', cor: '#22a77c', formato: 'inteiro', valor: (p) => p.compras },
  { id: 'conversao', nome: 'Taxa de conversão (%)', cor: '#11875d', formato: 'decimal', valor: (p) => (p.sessoes ? (p.compras / p.sessoes) * 100 : 0) },
  { id: 'receita', nome: 'Receita', cor: '#5f7bea', formato: 'moeda', valor: (p) => p.receita },
];

export function TrafegoGrafico({ serie, porDia }: { serie: PontoTrafego[]; porDia: boolean }) {
  const [id, setId] = useState('sessoes');
  const m = METRICAS.find((x) => x.id === id)!;
  return (
    <article className="card daily-card">
      <div className="daily-head">
        <div className="card-heading" style={{ marginBottom: 0 }}>
          <div>
            <span className="metric-dot" style={{ ['--tint' as string]: m.cor }} />
            <h3>{m.nome} {porDia ? 'por dia' : 'por mês'}</h3>
          </div>
        </div>
        <label className="daily-metrica">
          <span>Métrica</span>
          <div className="native-select">
            <select value={id} onChange={(e) => setId(e.target.value)}>
              {METRICAS.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
            </select>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
          </div>
        </label>
      </div>
      <div className="chart-wrap">
        <MonthlyBars id={`ga-${m.id}`} cor={m.cor} formato={m.formato} dados={serie.map((p) => ({ rotulo: p.rotulo, dica: p.dica, valor: m.valor(p), cor: p.falhou ? 'var(--danger)' : undefined }))} />
      </div>
      {serie.some((p) => p.falhou) && <p className="hint">Em vermelho, os dias em que a medição falhou.</p>}
    </article>
  );
}

/* ===== Tabelas ===== */

type Coluna = { titulo: string; valor: (l: LinhaTabela) => string; forte?: boolean };

const COL_SESSAO = (total: number): Coluna[] => [
  { titulo: 'Sessões', valor: (l) => inteiro(l.sessoes), forte: true },
  { titulo: '% do total', valor: (l) => taxa(l.sessoes, total) },
  { titulo: 'Engajamento', valor: (l) => taxa(l.engajadas, l.sessoes) },
  { titulo: 'Tempo/sessão', valor: (l) => tempo(l.sessoes ? l.segundos / l.sessoes : null) },
  { titulo: 'Carrinhos', valor: (l) => inteiro(l.carrinhos) },
  { titulo: 'Compras', valor: (l) => inteiro(l.compras), forte: true },
  { titulo: 'Conversão', valor: (l) => taxa(l.compras, l.sessoes) },
  { titulo: 'Receita', valor: (l) => moeda(l.receita) },
];
const COL_PAGINA: Coluna[] = [
  { titulo: 'Visualizações', valor: (l) => inteiro(l.visualizacoes), forte: true },
  { titulo: 'Usuários', valor: (l) => inteiro(l.usuarios) },
  { titulo: 'Tempo por usuário', valor: (l) => tempo(l.usuarios ? l.segundos / l.usuarios : null) },
];
/* ===== Peças: cores e curva ABC da planilha de gestão de estoque ===== */

type Chave = keyof LinhaPeca;
const COLUNAS_PECA: { chave: Chave; titulo: string }[] = [
  { chave: 'nome', titulo: 'Peça' },
  { chave: 'vistos', titulo: 'Itens vistos' },
  { chave: 'carrinhos', titulo: 'Adicionados ao carrinho' },
  { chave: 'comprados', titulo: 'Itens comprados' },
  { chave: 'receita', titulo: 'Receita' },
  { chave: 'ticket', titulo: 'Ticket médio' },
  { chave: 'taxaCarrinho', titulo: 'Tx. adição ao carrinho' },
  { chave: 'taxaConversao', titulo: 'Tx. conversão' },
  { chave: 'carrinhoCompra', titulo: 'Conversão do carrinho' },
  { chave: 'curva', titulo: 'Curva ABC' },
  { chave: 'cobertura60', titulo: 'Cobertura 60 dias' },
  { chave: 'cobertura90', titulo: 'Cobertura 90 dias' },
  { chave: 'cobertura180', titulo: 'Cobertura 180 dias' },
];
const TICKET_BAIXO = 140;
const PILULA: Record<Curva, string> = { A: 'ok', B: 'warn', C: 'info' };

function TaxaCelula({ v, bom, medio }: { v: number | null; bom: number; medio: number }) {
  const nota = v == null ? '' : v >= bom ? 'cel-ok' : v >= medio ? 'cel-warn' : 'cel-bad';
  return <td className={`num ${nota}`}>{v == null ? '—' : pct(v, 2)}</td>;
}

function TabelaPecas({ pecas, diasMedidos }: { pecas: LinhaPeca[]; diasMedidos: number }) {
  const [curva, setCurva] = useState<'todas' | Curva>('todas');
  const [ordem, setOrdem] = useState<{ chave: Chave; desc: boolean }>({ chave: 'vistos', desc: true });
  const linhas = pecas.filter((l) => curva === 'todas' || l.curva === curva).sort((a, b) => {
    const x = a[ordem.chave], y = b[ordem.chave];
    if (x == null || y == null) return Number(x == null) - Number(y == null); // sem valor vai para o fim
    const c = typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR') : x - Number(y);
    return ordem.desc ? -c : c;
  });
  const ordenar = (chave: Chave) =>
    setOrdem((o) => (o.chave === chave ? { chave, desc: !o.desc } : { chave, desc: chave !== 'nome' && chave !== 'curva' }));
  return (
    <>
      <div className="ga-curvas">
        <Botoes rotulo="Curva ABC" atual={curva} mudar={setCurva} opcoes={[{ id: 'todas', nome: 'Todas' }, { id: 'A', nome: 'Curva A' }, { id: 'B', nome: 'Curva B' }, { id: 'C', nome: 'Curva C' }]} />
      </div>
      <div className="table-scroll flush ga-alta">
        <table className="data-table ga-pecas">
          <thead>
            <tr>
              {COLUNAS_PECA.map((c) => {
                const ativa = c.chave === ordem.chave;
                return (
                  <th key={c.chave} className={c.chave === 'nome' ? undefined : 'num'} aria-sort={ativa ? (ordem.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" onClick={() => ordenar(c.chave)}>{c.titulo}{ativa && (ordem.desc ? ' ↓' : ' ↑')}</button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {linhas.length ? linhas.map((l) => (
              <tr key={l.nome}>
                <td className="ga-nome" title={l.nome}>{l.nome}</td>
                <td className="num"><b>{inteiro(l.vistos)}</b></td>
                <td className="num">{inteiro(l.carrinhos)}</td>
                <td className="num"><b>{inteiro(l.comprados)}</b></td>
                <td className="num">{moeda(l.receita)}</td>
                <td className={`num ${l.ticket != null && l.ticket <= TICKET_BAIXO ? 'cel-bad' : ''}`}>{l.ticket == null ? '—' : moeda(l.ticket)}</td>
                <TaxaCelula v={l.taxaCarrinho} bom={5} medio={2} />
                <TaxaCelula v={l.taxaConversao} bom={1.5} medio={0.5} />
                <TaxaCelula v={l.carrinhoCompra} bom={50} medio={15} />
                <td className="num"><span className={`pill ${PILULA[l.curva]}`}>{l.curva}</span></td>
                <td className="num">{inteiro(l.cobertura60)}</td>
                <td className="num">{inteiro(l.cobertura90)}</td>
                <td className="num">{inteiro(l.cobertura180)}</td>
              </tr>
            )) : <tr><td className="empty-row" colSpan={COLUNAS_PECA.length}>Nenhuma peça neste filtro.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Clique no título de uma coluna para ordenar. Cobertura: quantas unidades a peça venderia em 60, 90 e 180 dias no
        ritmo {diasMedidos === 1 ? 'do único dia medido' : `dos ${diasMedidos} dias medidos`} no período.
      </p>
    </>
  );
}

function Tabela({ nome, linhas, colunas }: { nome: string; linhas: LinhaTabela[]; colunas: Coluna[] }) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>{nome}</th>
            {colunas.map((c) => <th key={c.titulo} className="num">{c.titulo}</th>)}
          </tr>
        </thead>
        <tbody>
          {linhas.length ? linhas.map((l) => (
            <tr key={l.nome}>
              <td className="ga-nome" title={l.nome}>{l.nome}</td>
              {colunas.map((c) => <td key={c.titulo} className="num">{c.forte ? <b>{c.valor(l)}</b> : c.valor(l)}</td>)}
            </tr>
          )) : (
            <tr><td className="empty-row" colSpan={colunas.length + 1}>Sem dados neste período.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Cabecalho({ cor, titulo, children }: { cor: string; titulo: string; children?: React.ReactNode }) {
  return (
    <div className="card-heading wrap">
      <div><span className="metric-dot" style={{ ['--tint' as string]: cor }} /><h3>{titulo}</h3></div>
      {children}
    </div>
  );
}

export function AquisicaoTabela({ canais, origens, campanhas, total }: { canais: LinhaTabela[]; origens: LinhaTabela[]; campanhas: LinhaTabela[]; total: number }) {
  const [v, setV] = useState<'canal' | 'origem' | 'campanha'>('canal');
  const linhas = { canal: canais, origem: origens, campanha: campanhas }[v];
  return (
    <article className="card">
      <Cabecalho cor="var(--blue)" titulo="De onde vêm as visitas">
        <Botoes rotulo="Ver por" atual={v} mudar={setV} opcoes={[{ id: 'canal', nome: 'Canal' }, { id: 'origem', nome: 'Origem / mídia' }, { id: 'campanha', nome: 'Campanha' }]} />
      </Cabecalho>
      <Tabela nome={{ canal: 'Canal', origem: 'Origem / mídia', campanha: 'Campanha' }[v]} linhas={linhas} colunas={COL_SESSAO(total)} />
    </article>
  );
}

export function PaginasTabela({ paginas, entradas, pecas, total, diasMedidos }: { paginas: LinhaTabela[]; entradas: LinhaTabela[]; pecas: LinhaPeca[]; total: number; diasMedidos: number }) {
  const [v, setV] = useState<'peca' | 'pagina' | 'entrada'>('peca');
  return (
    <article className="card">
      <Cabecalho cor="var(--violet)" titulo={{ peca: 'Desempenho das peças', pagina: 'Páginas mais visitadas', entrada: 'Páginas por onde as clientes entram' }[v]}>
        <Botoes rotulo="Ver" atual={v} mudar={setV} opcoes={[{ id: 'peca', nome: 'Peças' }, { id: 'pagina', nome: 'Páginas visitadas' }, { id: 'entrada', nome: 'Páginas de entrada' }]} />
      </Cabecalho>
      {v === 'peca' ? <TabelaPecas pecas={pecas} diasMedidos={diasMedidos} />
        : v === 'pagina' ? <Tabela nome="Página" linhas={paginas} colunas={COL_PAGINA} />
        : <Tabela nome="Página de entrada" linhas={entradas} colunas={COL_SESSAO(total)} />}
    </article>
  );
}

const COL_CIDADE = (total: number): Coluna[] => [
  { titulo: 'Usuários', valor: (l) => inteiro(l.usuarios), forte: true },
  { titulo: '% do total', valor: (l) => taxa(l.usuarios, total) },
  { titulo: 'Compras', valor: (l) => inteiro(l.compras) },
  { titulo: 'Receita', valor: (l) => moeda(l.receita) },
];

export function CidadesTabela({ cidades, total }: { cidades: LinhaTabela[]; total: number }) {
  return (
    <article className="card span-2">
      <Cabecalho cor="var(--cyan)" titulo="Cidades" />
      <Tabela nome="Cidade" linhas={cidades} colunas={COL_CIDADE(total)} />
    </article>
  );
}

/* ===== Ano a ano ===== */

type Totais = { sessoes: number; addCarrinho: number; checkout: number; compras: number; receita: number };
type MesHist = Totais & { mes: string };
type MetHist = keyof Totais | 'conversao';
const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const CORES_ANO = ['var(--primary)', 'var(--amber)', 'var(--faint)']; // do ano mais novo para o mais antigo

export function AnoAAno({ historico, mesHoje }: { historico: MesHist[]; mesHoje: string }) {
  const [v, setV] = useState<MetHist>('sessoes');
  const anos = [...new Set(historico.map((h) => h.mes.slice(0, 4)))].sort().slice(-3);
  const por = new Map(historico.map((h) => [h.mes, h]));
  const valor = (h: Totais) => (v === 'conversao' ? (h.sessoes ? (h.compras / h.sessoes) * 100 : 0) : h[v]);
  const formatar = (n: number) => (v === 'conversao' ? pct(n, 2) : v === 'receita' ? moeda(n) : inteiro(n));
  const total = (ano: string) => valor(historico.filter((h) => h.mes.startsWith(ano)).reduce<Totais>(
    (s, h) => ({ sessoes: s.sessoes + h.sessoes, addCarrinho: s.addCarrinho + h.addCarrinho, checkout: s.checkout + h.checkout, compras: s.compras + h.compras, receita: s.receita + h.receita }),
    { sessoes: 0, addCarrinho: 0, checkout: 0, compras: 0, receita: 0 },
  ));
  const series = anos.map((ano, i) => ({ ano, cor: CORES_ANO[anos.length - 1 - i], destaque: i === anos.length - 1 }));
  const dados = NOMES_MES.map((nome, i) => {
    const mm = String(i + 1).padStart(2, '0');
    const doMes = anos.map((ano) => por.get(`${ano}-${mm}`));
    return {
      rotulo: nome.slice(0, 3),
      dica: mesHoje.endsWith(`-${mm}`) ? `${nome} (${mesHoje.slice(0, 4)} em andamento)` : nome,
      ...Object.fromEntries(anos.map((ano, k) => [ano, doMes[k] ? valor(doMes[k]) : null])),
    };
  });
  return (
    <article className="card">
      <Cabecalho cor="var(--amber)" titulo="Mês a mês, comparando os anos">
        <Botoes rotulo="Métrica" atual={v} mudar={setV} opcoes={[
          { id: 'sessoes', nome: 'Sessões' }, { id: 'addCarrinho', nome: 'Carrinhos' }, { id: 'checkout', nome: 'Checkouts' },
          { id: 'compras', nome: 'Compras' }, { id: 'conversao', nome: 'Conversão' }, { id: 'receita', nome: 'Receita' },
        ]} />
      </Cabecalho>
      <div className="chart-wrap">
        <LinhasPorAno dados={dados} series={series} formato={v === 'receita' ? 'moeda' : v === 'conversao' ? 'decimal' : 'inteiro'} sufixo={v === 'conversao' ? '%' : ''} />
      </div>
      <div className="chart-legend">
        {series.map((l) => <span key={l.ano}><i style={{ background: l.cor }} />{l.ano} · {v === 'conversao' ? 'média' : 'total'} <b>{formatar(total(l.ano))}</b></span>)}
      </div>
    </article>
  );
}
