import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { io } from 'next/cache';
import { Info } from '@/components/Info';
import { Masthead } from '@/components/Masthead';
import { PeriodPicker, RefreshButton } from '@/components/Controls';
import { Donut, MonthlyBars } from '@/components/Charts';
import { ClassificacaoClientes } from '@/components/ClassificacaoClientes';
import { calcularClassificacao } from '@/lib/classificacao';
import type { Classificacao } from '@/lib/rfm';
import { getSalesData, type SalesData } from '@/lib/data';
import { getFinanceiroData } from '@/lib/financeiro-data';
import { calcularFinanceiro, type Financeiro } from '@/lib/financeiro';
import { dataBR, inteiro, moeda, pct } from '@/lib/format';
import { calcularPainel, rotuloMesCurto, type Painel } from '@/lib/metrics';
import { dePeriodo, nomeCurto } from '@/lib/periodo';
import { numeroBR } from '@/lib/numero';

export const metadata: Metadata = { title: 'Clientes · Usenanô' };

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };
const rs = (v: number) => moeda(v);

export default function ClientesPage({ searchParams }: Props) {
  return (
    <div className="app-shell">
      <Masthead destaque="Clientes" aba="clientes" />
      <main>
        <Suspense fallback={<Carregando />}>
          <Conteudo searchParams={searchParams} />
        </Suspense>
      </main>
      <footer>
        <span>Usenanô · Loja Integrada</span>
        <span>Pedidos cancelados e com pagamento devolvido não entram nos números.</span>
      </footer>
    </div>
  );
}

function Carregando() {
  return (
    <section aria-label="Carregando">
      <div className="loading-line"><span /></div>
      <div className="skeleton-grid"><div /><div /><div /><div /></div>
      <div className="skeleton-block" />
    </section>
  );
}

async function Conteudo({ searchParams }: Props) {
  const sp = await searchParams;
  await io();
  const mesParam = typeof sp.mes === 'string' ? sp.mes : undefined;

  let p: Painel | null = null;
  let f: Financeiro | null = null;
  let classificacao: Classificacao | null = null;
  try {
    const [dados, fin] = await Promise.all([getSalesData(), getFinanceiroData()]);
    p = calcularPainel(dados, mesParam);
    f = calcularFinanceiro(fin, mesParam);
    classificacao = classificacaoDaBase(dados);
  } catch (e) {
    console.error(e);
  }
  if (!p || !f) {
    return (
      <section className="state-card">
        <div className="state-icon">!</div>
        <h2>Não foi possível carregar os dados</h2>
        <p>O banco de dados não respondeu. Se o projeto do Supabase estiver pausado, reative-o e recarregue a página.</p>
      </section>
    );
  }

  const per = p.periodo;
  const ehMes = per.tipo === 'mes';
  const investido = f.serie.reduce((s, x) => s + x.gasto, 0);
  const investidoSem = f.serie.reduce((s, x) => s + x.gastoSem, 0);

  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">{p.ehAtual ? `Até ${dataBR(p.hoje)}` : ehMes ? 'Mês fechado' : 'Período fechado'}</p>
          <h2>
            Clientes {dePeriodo(per).split(' ')[0]} <span>{nomeCurto(per)}</span>
          </h2>
          <p className="lead">
            Quantas clientes chegaram, quantas voltaram e quem está deixando de comprar.
          </p>
        </div>
        <div className="hero-actions">
          <PeriodPicker tipo={per.tipo} atual={per.chave} opcoes={p.opcoes} equivalentes={p.equivalentes} />
          <RefreshButton />
        </div>
      </section>

      <section className="section" aria-labelledby="t-resumo">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Resumo</p>
            <h2 id="t-resumo">Chegaram e voltaram</h2>
          </div>
          <span className="caption">{inteiro(f.totalClientes)} clientes até o fim {dePeriodo(per)}</span>
        </div>
        <Kpis f={f} />
      </section>

      <section className="section" aria-labelledby="t-novas">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Aquisição</p>
            <h2 id="t-novas">
              Clientes novas {dePeriodo(per)}
            </h2>
          </div>
          <span className="caption">
            {f.novasPor === 'dia' ? 'Por dia' : 'Por mês'} · quem comprou pela 1ª vez na loja (anúncio e orgânico)
          </span>
        </div>
        <div className="chart-grid two">
          <article className="card">
            <CardHeading
              cor="#2a9dbb"
              titulo={f.novasPor === 'dia' ? 'Clientes novas por dia' : 'Clientes novas por mês'}
              nota={`Total: ${inteiro(f.novasTotal)} · ${nomeCurto(f.anterior)}: ${inteiro(f.novasAntes)} · média: ${numeroBR(
                f.novasSerie.length ? f.novasTotal / f.novasSerie.length : 0,
                1,
              )} por ${f.novasPor === 'dia' ? 'dia' : 'mês'}`}
            />
            <div className="chart-wrap short">
              <MonthlyBars id="novas" cor="#2a9dbb" formato="inteiro" dados={f.novasSerie} />
            </div>
          </article>
          <article className="card">
            <CardHeading cor="var(--violet)" titulo="Custo por cliente nova" nota="anúncio com imposto ÷ clientes novas" />
            <div className="chart-wrap short">
              <MonthlyBars id="cac" cor="#8b68df" corImposto="#d3c1ff" formato="moeda" dados={f.serie.map((s) => ({ rotulo: s.rotulo, valor: s.cac ?? 0, semImposto: s.cacSem, destaque: per.meses.includes(s.mes) }))} />
            </div>
            {investido > investidoSem && (
              <div className="chart-legend">
                <span><i style={{ background: '#8b68df' }} /> sem imposto</span>
                <span><i style={{ background: '#d3c1ff' }} /> imposto da Meta</span>
              </div>
            )}
          </article>
        </div>
      </section>

      {classificacao && (
        <section className="section" aria-labelledby="t-base">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">Base de clientes</p>
              <h2 id="t-base">Quem está comprando e quem está sumindo</h2>
            </div>
          </div>
          <ClassificacaoClientes dados={classificacao} />
        </section>
      )}

      <section className="section" aria-labelledby="t-ltv">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Clientes que voltam</p>
            <div className="title-with-info">
              <h2 id="t-ltv">Recompra e LTV</h2>
              <InfoLtv f={f} />
            </div>
          </div>
          <span className="caption">{inteiro(f.totalClientes)} clientes até o fim {dePeriodo(per)}</span>
        </div>
        <div className="chart-grid">
          <article className="card span-2">
            <CardHeading cor="var(--amber)" titulo="Quanto uma cliente vale com o tempo" nota={`CPA máximo = valor gasto × ${pct(f.mcPct12)} que sobra (12 meses)`} />
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Janela</th>
                    <th className="num">Gasto por cliente</th>
                    <th className="num">Pedidos</th>
                    <th className="num">Voltaram a comprar</th>
                    <th className="num">CPA máximo (empate)</th>
                  </tr>
                </thead>
                <tbody>
                  {f.ltv.map((l) => (
                    <tr key={l.janela}>
                      <td><b>{l.janela}</b> <span className="muted">· {inteiro(l.clientes)} clientes</span></td>
                      <td className="num">{rs(l.gasto)}</td>
                      <td className="num">{numeroBR(l.pedidos)}</td>
                      <td className="num">{l.volta == null ? '—' : pct(l.volta)}</td>
                      <td className="num"><b>{rs(l.cpa)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="card">
            <CardHeading cor="var(--coral)" titulo="Clientes por nº de compras" nota="por clientes" />
            <Donut dados={f.recompra} formato="inteiro" centro={pct(f.pctVoltam)} centroLegenda="voltam" />
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="t-clientes">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Perfil</p>
            <h2 id="t-clientes">Quem mais compra</h2>
          </div>
          <span className="caption">Clientes: {rotuloMesCurto(p.inicioJanela)} a {rotuloMesCurto(p.ultimoMes)}</span>
        </div>
        <div className="chart-grid">
          <article className="card span-2">
            <CardHeading cor="var(--amber)" titulo="Melhores clientes · Top 10" nota="por valor comprado" />
            <TopClientes painel={p} />
          </article>
          <article className="card">
            <CardHeading cor="var(--coral)" titulo="Idade da base de clientes" nota={`${inteiro(p.totalIdades)} com nascimento`} />
            <Donut dados={p.idades} formato="inteiro" centro={inteiro(p.totalIdades)} centroLegenda="clientes" />
          </article>
        </div>
      </section>
    </>
  );
}

function Kpis({ f }: { f: Financeiro }) {
  const d = f.novasAntes ? ((f.novasTotal - f.novasAntes) / f.novasAntes) * 100 : null;
  const cac = f.atual.gasto && f.novasTotal ? f.atual.gasto / f.novasTotal : null;
  const cacSem = f.atual.gastoSem && f.novasTotal ? f.atual.gastoSem / f.novasTotal : null;
  const ano = f.ltv[f.ltv.length - 1];
  const cards: { t: string; cor: string; v: string; sem?: string | null; chip: string; tipo: string; nota: string; info?: ReactNode }[] = [
    { t: 'Clientes novas', cor: 'var(--cyan)', v: inteiro(f.novasTotal), chip: d == null ? '—' : `${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${pct(Math.abs(d))}`, tipo: d == null ? 'flat' : d > 0 ? 'up' : 'down', nota: `antes: ${inteiro(f.novasAntes)}` },
    { t: 'Custo por cliente nova', cor: 'var(--violet)', v: cac == null ? '—' : rs(cac), sem: cacSem != null && cac! > cacSem ? rs(cacSem) : null, chip: 'anúncio ÷ novas', tipo: 'flat', nota: 'inclui orgânico' },
    { t: 'Já voltaram a comprar', cor: 'var(--coral)', v: pct(f.pctVoltam), chip: 'da base', tipo: 'flat', nota: 'compraram 2 vezes ou mais' },
    { t: 'Gasto por cliente em 1 ano', cor: 'var(--amber)', v: rs(ano.gasto), chip: `${numeroBR(ano.pedidos)} pedidos`, tipo: 'flat', nota: 'em média (LTV)', info: (
      <>
        <b>Responde: quanto uma cliente deixa na loja no primeiro ano?</b>
        <span>
          É o LTV de 1 ano: a média do que cada cliente gastou desde a 1ª compra até completar 12 meses, somando as vezes
          em que voltou.
        </span>
        <span><b>Como é calculado:</b> tudo o que essas clientes gastaram no primeiro ano ÷ número de clientes.</span>
        <ul>
          <li>Só entra quem fez a 1ª compra há pelo menos 1 ano: {inteiro(ano.clientes)} clientes.</li>
          <li>Sem frete e sem pedidos cancelados ou devolvidos.</li>
          <li><b>{numeroBR(ano.pedidos)} pedidos:</b> quantas vezes cada uma comprou, em média, nesse ano.</li>
        </ul>
      </>
    ) },
  ];
  return (
    <div className="kpi-grid">
      {cards.map((k) => (
        <article key={k.t} className="kpi-card" style={{ ['--tint' as string]: k.cor }}>
          <div className="kpi-label">
            <span className="metric-dot" />{k.t}
            {k.info && <Info id="info-gasto-ano" rotulo={`O que é ${k.t}`} lado="fim">{k.info}</Info>}
          </div>
          <div className="kpi-value">{k.v}</div>
          {k.sem && <div className="kpi-sem">sem imposto: {k.sem}</div>}
          <div className={`kpi-delta ${k.tipo}`}><strong>{k.chip}</strong><span>{k.nota}</span></div>
        </article>
      ))}
    </div>
  );
}

/** Se a classificação falhar, o resto da página continua no ar. */
function classificacaoDaBase(dados: SalesData) {
  try {
    return calcularClassificacao(dados);
  } catch (e) {
    console.error('[classificacao]', e);
    return null;
  }
}

function CardHeading({ cor, titulo, nota }: { cor: string; titulo: string; nota?: string }) {
  return (
    <div className="card-heading">
      <div>
        <span className="metric-dot" style={{ ['--tint' as string]: cor }} />
        <h3>{titulo}</h3>
      </div>
      {nota && <p>{nota}</p>}
    </div>
  );
}

function iniciais(nome: string) {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '?';
}

function TopClientes({ painel }: { painel: Painel }) {
  if (!painel.topClientes.length) return <div className="empty">Sem pedidos no período.</div>;
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th>Cliente</th>
            <th className="num">Total comprado</th>
            <th className="num">Pedidos</th>
            <th className="num">Ticket médio</th>
            <th className="num">Última compra</th>
          </tr>
        </thead>
        <tbody>
          {painel.topClientes.map((c, i) => (
            <tr key={i}>
              <td>
                <div className="client-cell">
                  <span className="rank-num">{i + 1}</span>
                  <span className="avatar">{iniciais(c.nome)}</span>
                  <span>{c.nome}</span>
                </div>
              </td>
              <td className="num"><b>{moeda(c.total)}</b></td>
              <td className="num">{inteiro(c.compras)}</td>
              <td className="num">{moeda(c.ticket)}</td>
              <td className="num">{dataBR(c.ultima)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const reais = (v: number) => `R$ ${Math.floor(v).toLocaleString('pt-BR')}`;

/** Ícone "i" com a leitura da tabela de LTV ao passar o mouse (ou tocar). */
function InfoLtv({ f }: { f: Financeiro }) {
  const [primeira, d90, , ano] = f.ltv;
  return (
    <Info id="info-ltv" rotulo="Como ler a tabela de LTV">
        <b>Como ler</b>
        <span>
          Cada linha soma o que a cliente gastou desde a 1ª compra, dentro do prazo. Só entra quem já completou o
          prazo, por isso o nº de clientes cai.
        </span>
        <span>
          <b>CPA máximo</b> = gasto × {pct(f.mcPct12)}, o que sobra de cada venda depois de peça, taxas, Loja
          Integrada, embalagem e frete (média de 12 meses). Empate = lucro zero, antes dos custos fixos.
        </span>
        <ul>
          <li><b>Até {reais(primeira.cpa)}:</b> a 1ª compra já paga o anúncio. Use como teto.</li>
          <li><b>Até {reais(d90.cpa)}:</b> recupera em ~3 meses, se o caixa aguentar.</li>
          <li><b>Perto de {reais(ano.cpa)}:</b> só volta em 1 ano ({pct(ano.volta ?? 0, 0)} voltam). Evite.</li>
        </ul>
    </Info>
  );
}
