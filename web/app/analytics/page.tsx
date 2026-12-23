import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { io } from 'next/cache';
import { AnoAAno, AquisicaoTabela, CidadesTabela, PaginasTabela, TrafegoGrafico } from '@/components/AnalyticsPaineis';
import { PeriodPicker, RefreshButton } from '@/components/Controls';
import { Info } from '@/components/Info';
import { Masthead } from '@/components/Masthead';
import { getAnalyticsData } from '@/lib/analytics-data';
import { calcularAnalytics, type Analytics } from '@/lib/analytics';
import { dataBR, inteiro, moeda, pct } from '@/lib/format';
import { hojeSaoPaulo } from '@/lib/metrics';
import { numeroBR } from '@/lib/numero';
import { aPeriodo, dePeriodo, lerPeriodo, nomeCurto } from '@/lib/periodo';

export const metadata: Metadata = { title: 'Analytics · Usenanô' };

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

export default function AnalyticsPage({ searchParams }: Props) {
  return (
    <div className="app-shell">
      <Masthead destaque="Analytics" aba="analytics" />
      <main>
        <Suspense
          fallback={
            <section aria-label="Carregando">
              <div className="loading-line"><span /></div>
              <div className="skeleton-grid"><div /><div /><div /><div /></div>
              <div className="skeleton-block" />
            </section>
          }
        >
          <Conteudo searchParams={searchParams} />
        </Suspense>
      </main>
      <footer>
        <span>Usenanô · Google Analytics 4 · atualiza junto com as vendas</span>
        <span>Hoje e ontem são parciais: o Google leva de 24 a 48 horas para fechar cada dia.</span>
      </footer>
    </div>
  );
}

async function Conteudo({ searchParams }: Props) {
  const sp = await searchParams;
  await io();

  let a: Analytics | null = null;
  let erro = false;
  try {
    const periodo = lerPeriodo(typeof sp.mes === 'string' ? sp.mes : undefined, hojeSaoPaulo().slice(0, 7));
    a = calcularAnalytics(await getAnalyticsData(periodo.meses), periodo);
  } catch (e) {
    console.error('[analytics]', e);
    erro = true;
  }
  if (!a) {
    return (
      <section className="state-card">
        <div className="state-icon">!</div>
        <h2>{erro ? 'Não foi possível carregar os dados' : 'Aguardando os dados do Google Analytics'}</h2>
        <p>
          {erro
            ? 'O banco de dados não respondeu, ou as tabelas do Analytics ainda não foram criadas pela sincronização.'
            : 'Eles aparecem aqui depois da próxima sincronização.'}
        </p>
      </section>
    );
  }

  const per = a.periodo;
  const ehMes = per.tipo === 'mes';
  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">
            {a.ehAtual ? `Até ${dataBR(a.hoje)} · ${ehMes ? 'mês' : 'período'} em andamento` : ehMes ? 'Mês fechado' : 'Período fechado'}
          </p>
          <h2>Analytics {dePeriodo(per).split(' ')[0]} <span>{nomeCurto(per)}</span></h2>
          <p className="lead">Quem visita o site, de onde vem, o que olha e em que etapa desiste da compra, pelo Google Analytics.</p>
        </div>
        <div className="hero-actions">
          <PeriodPicker tipo={per.tipo} atual={per.chave} opcoes={a.opcoes} equivalentes={a.equivalentes} />
          <RefreshButton />
        </div>
      </section>

      {a.avisos.map((f) => (
        <div key={f.desde} className="alert" role="note">
          <b>{f.aberta ? `O Google Analytics parou de medir em ${dataBR(f.desde)}` : `O Google Analytics não mediu de ${dataBR(f.desde)} a ${dataBR(f.ate)}`}</b>
          <span>
            Nesses dias ele registrou {inteiro(f.compras)} {f.compras === 1 ? 'compra' : 'compras'}, enquanto a loja
            recebeu {inteiro(f.pedidos)} {f.pedidos === 1 ? 'pedido' : 'pedidos'}. Foi a medição do site que falhou, não as
            visitas. Os números desses dias estão incompletos.
          </span>
        </div>
      ))}

      <section className="section" aria-labelledby="t-resumo">
        <div className="section-title-row">
          <div><p className="eyebrow">Resumo</p><h2 id="t-resumo">Visitas e engajamento</h2></div>
          <span className="caption">Comparado {aPeriodo(a.anterior)}{a.ehAtual ? ', nos mesmos dias' : ''}</span>
        </div>
        <Kpis a={a} />
      </section>

      <section className="section" aria-label="Evolução">
        <TrafegoGrafico serie={a.serie} porDia={a.porDia} />
      </section>

      <section className="section" aria-labelledby="t-funil">
        <div className="section-title-row">
          <div><p className="eyebrow">Caminho da compra</p><h2 id="t-funil">Da visita ao pedido</h2></div>
          <span className="caption">Quantas pessoas chegaram a cada etapa</span>
        </div>
        <div className="chart-grid">
          <article className="card span-2"><Funil a={a} /></article>
          <article className="card">
            <Titulo cor="var(--mint)" titulo="Analytics e loja batem?" />
            <div className="goal-facts">
              <div><span>Compras no Analytics</span><b>{inteiro(a.atual.compras)}</b></div>
              <div><span>Pedidos feitos na loja</span><b>{inteiro(a.pedidosLoja)}</b></div>
              <div><span>Quanto o Analytics enxergou</span><b>{parte(a.atual.compras, a.pedidosLoja)}</b></div>
              {a.foraDaFalha && (
                <div><span>Só nos dias com medição</span><b>{parte(a.foraDaFalha.compras, a.foraDaFalha.pedidos)}</b></div>
              )}
            </div>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="t-aq">
        <div className="section-title-row">
          <div><p className="eyebrow">Aquisição de tráfego</p><h2 id="t-aq">De onde vêm as clientes</h2></div>
          {a.pago.sessoes > 0 && (
            <span className="caption">
              Anúncios trazem {parte(a.pago.sessoes, a.atual.sessoes)} das visitas e {parte(a.pago.compras, a.atual.compras)} das compras
            </span>
          )}
        </div>
        <AquisicaoTabela canais={a.canais} origens={a.origens} campanhas={a.campanhas} total={a.atual.sessoes} />
      </section>

      <section className="section" aria-labelledby="t-pag">
        <div className="section-title-row">
          <div><p className="eyebrow">Conteúdo</p><h2 id="t-pag">O que elas olham no site</h2></div>
        </div>
        <PaginasTabela paginas={a.paginas} entradas={a.entradas} pecas={a.pecas} total={a.atual.sessoes} diasMedidos={a.diasMedidos} />
      </section>

      <section className="section" aria-labelledby="t-quem">
        <div className="section-title-row">
          <div><p className="eyebrow">Público</p><h2 id="t-quem">Quem visita</h2></div>
        </div>
        <div className="chart-grid">
          <CidadesTabela cidades={a.cidades} total={a.usuariosCidades} />
          <article className="card">
            <Titulo cor="var(--mint)" titulo="Novas e que voltaram" nota="por usuários" />
            {a.usuarios?.usuarios ? (
              <Barras
                total={a.usuarios.usuarios}
                itens={[
                  { nome: 'Primeira visita', v: a.usuarios.novos },
                  { nome: 'Já tinham visitado', v: Math.max(0, a.usuarios.usuarios - a.usuarios.novos) },
                ]}
              />
            ) : <div className="empty">Sem dados neste período.</div>}
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="t-hist">
        <div className="section-title-row">
          <div><p className="eyebrow">Histórico</p><h2 id="t-hist">Ano a ano</h2></div>
        </div>
        <AnoAAno historico={a.historico} mesHoje={a.hoje.slice(0, 7)} />
      </section>
    </>
  );
}

function Titulo({ cor, titulo, nota }: { cor: string; titulo: string; nota?: string }) {
  return (
    <div className="card-heading">
      <div><span className="metric-dot" style={{ ['--tint' as string]: cor }} /><h3>{titulo}</h3></div>
      {nota && <p>{nota}</p>}
    </div>
  );
}

function tempo(s: number | null) {
  if (s == null) return '—';
  const t = Math.round(s);
  return t >= 60 ? `${Math.floor(t / 60)}min ${String(t % 60).padStart(2, '0')}s` : `${t}s`;
}

/** Variação em %; `pontos` compara duas taxas em pontos percentuais. */
function variacao(agora: number | null, antes: number | null, pontos = false) {
  if (agora == null || antes == null || (!pontos && antes === 0)) return { chip: '—', tipo: 'flat' };
  const v = pontos ? agora - antes : ((agora - antes) / antes) * 100;
  const seta = v > 0 ? '▲ ' : v < 0 ? '▼ ' : '';
  return {
    chip: `${seta}${pontos ? `${numeroBR(Math.abs(v), 1)} p.p.` : pct(Math.abs(v))}`,
    tipo: Math.abs(v) < 0.05 ? 'flat' : v > 0 ? 'up' : 'down',
  };
}

function Kpis({ a }: { a: Analytics }) {
  const { atual: t, antes: o, taxas: x, taxasAntes: y } = a;
  const p1 = (v: number | null) => (v == null ? '—' : pct(v));
  const cards: { titulo: string; cor: string; valor: string; delta: { chip: string; tipo: string }; nota: string; info?: ReactNode }[] = [
    {
      titulo: 'Taxa de conversão', cor: 'var(--success)', valor: x.conversao == null ? '—' : pct(x.conversao, 2), delta: variacao(x.conversao, y.conversao, true),
      nota: `${inteiro(t.compras)} compras · ${moeda(t.receita)}`,
      info: <span>Compras registradas pelo Google Analytics ÷ sessões.</span>,
    },
    {
      titulo: 'Sessões', cor: 'var(--blue)', valor: inteiro(t.sessoes), delta: variacao(t.sessoes, o.sessoes), nota: `antes: ${inteiro(o.sessoes)}`,
      info: <span>Cada visita ao site. A mesma pessoa pode ter várias sessões.</span>,
    },
    {
      titulo: 'Usuários', cor: 'var(--cyan)', valor: a.usuarios ? inteiro(a.usuarios.usuarios) : '—',
      // Usuário único não se soma por dia: em andamento, não há "mesmos dias" para comparar
      delta: a.ehAtual ? { chip: 'em andamento', tipo: 'flat' } : variacao(a.usuarios?.usuarios ?? null, a.usuariosAntes?.usuarios ?? null),
      nota: a.usuariosAntes ? `${nomeCurto(a.anterior)}${a.ehAtual ? ' inteiro' : ''}: ${inteiro(a.usuariosAntes.usuarios)}` : '',
      info: <span>Pessoas diferentes que visitaram o site no período, contadas uma vez cada.</span>,
    },
    {
      titulo: 'Páginas vistas', cor: 'var(--violet)', valor: inteiro(t.visualizacoes), delta: variacao(t.visualizacoes, o.visualizacoes),
      nota: x.paginasPorSessao == null ? '' : `${numeroBR(x.paginasPorSessao, 1)} por sessão`,
    },
    {
      titulo: 'Taxa de engajamento', cor: 'var(--mint)', valor: p1(x.engajamento), delta: variacao(x.engajamento, y.engajamento, true), nota: `antes: ${p1(y.engajamento)}`,
      info: <span>Sessões com mais de 10 segundos, 2 ou mais páginas ou um evento principal. O restante entrou e saiu.</span>,
    },
    {
      titulo: 'Tempo engajado por sessão', cor: 'var(--mint)', valor: tempo(x.segundosPorSessao), delta: variacao(x.segundosPorSessao, y.segundosPorSessao), nota: `antes: ${tempo(y.segundosPorSessao)}`,
    },
    {
      titulo: 'Adições ao carrinho', cor: 'var(--amber)', valor: inteiro(t.addCarrinho), delta: variacao(t.addCarrinho, o.addCarrinho), nota: `antes: ${inteiro(o.addCarrinho)}`,
    },
    {
      titulo: 'Checkouts iniciados', cor: 'var(--coral)', valor: inteiro(t.checkout), delta: variacao(t.checkout, o.checkout), nota: `antes: ${inteiro(o.checkout)}`,
    },
  ];
  return (
    <div className="kpi-grid ga-kpis">
      {cards.map((k, i) => (
        <article key={k.titulo} className="kpi-card" style={{ ['--tint' as string]: k.cor }}>
          <div className="kpi-label">
            <span className="metric-dot" />{k.titulo}
            {k.info && <Info id={`ga-info-${i}`} rotulo={`O que é ${k.titulo}`} lado="fim">{k.info}</Info>}
          </div>
          <div className="kpi-value">{k.valor}</div>
          <div className={`kpi-delta ${k.delta.tipo}`}><strong>{k.delta.chip}</strong><span>{k.nota}</span></div>
        </article>
      ))}
    </div>
  );
}

const parte = (a: number, b: number) => (b > 0 ? pct((a / b) * 100, 0) : '—');

/** Lista com barras; sem `total`, cada item é comparado com o anterior (funil). */
function Barras({ itens, total }: { itens: { nome: string; v: number }[]; total?: number }) {
  const base = (total ?? itens[0].v) || 1;
  return (
    <ul className="rank-list">
      {itens.map((e, i) => {
        const ref = total ?? (i ? itens[i - 1].v : e.v);
        return (
          <li key={e.nome}>
            <div className="rank-top">
              <span>{e.nome}</span>
              <b>{inteiro(e.v)}<span className="muted"> · {ref ? pct((e.v / ref) * 100) : '—'}</span></b>
            </div>
            <div className="rank-bar"><i style={{ width: `${Math.min(100, (e.v / base) * 100)}%` }} /></div>
          </li>
        );
      })}
    </ul>
  );
}

function Funil({ a }: { a: Analytics }) {
  const u = a.usuarios;
  return (
    <>
      <Titulo cor="var(--primary)" titulo="Funil do site" nota="% em relação à etapa anterior" />
      {u?.usuarios ? (
        <Barras
          itens={[
            { nome: 'Visitaram o site', v: u.usuarios },
            { nome: 'Viram uma peça', v: u.produto },
            { nome: 'Colocaram no carrinho', v: u.carrinho },
            { nome: 'Iniciaram o checkout', v: u.checkout },
            { nome: 'Compraram', v: u.compra },
          ]}
        />
      ) : <div className="empty">Sem dados neste período.</div>}
    </>
  );
}
