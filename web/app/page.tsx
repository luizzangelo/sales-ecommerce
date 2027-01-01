import { Suspense, type ReactNode } from 'react';
import { Info } from '@/components/Info';
import { numeroBR } from '@/lib/numero';
import { io } from 'next/cache';
import { Masthead } from '@/components/Masthead';
import { getGa4Totais, getMetaDiario, getMetas, getSalesData } from '@/lib/data';
import { getFinanceiroData, type DadosFinanceiro } from '@/lib/financeiro-data';
import { calcularFinanceiro, type Financeiro } from '@/lib/financeiro';
import { calcularPainel, nomeMes, rotuloMesCurto, type Painel } from '@/lib/metrics';
import { aPeriodo, dePeriodo, nomeCurto } from '@/lib/periodo';
import { dataBR, inteiro, moeda, moedaCurta, pct } from '@/lib/format';
import { PeriodPicker, RefreshButton } from '@/components/Controls';
import { Donut, MonthlyBars } from '@/components/Charts';
import { MetaEditor } from '@/components/MetaEditor';
import { PrevistoNaMeta, SimulacaoProvider, Simulador } from '@/components/Simulador';
import { VendasPorDia } from '@/components/VendasPorDia';
import { calcularReal, type RealDoMes } from '@/lib/simulador';
import { coresEnvio, coresPagamento } from '@/lib/cores';

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

export default function Page({ searchParams }: Props) {
  return (
    <div className="app-shell">
      <Masthead destaque="Vendas" aba="vendas" />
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

  let painel: Painel | null = null;
  let financeiro: Financeiro | null = null;
  let real: RealDoMes | null = null;
  try {
    const [dados, metas, metaDiaria, fin] = await Promise.all([
      getSalesData(),
      getMetas(),
      getMetaDiario(),
      getFinanceiroData().catch((e) => {
        console.error('[financeiro]', e);
        return null;
      }),
    ]);
    painel = calcularPainel(dados, mesParam, metas, metaDiaria, fin?.premissas.impostoMeta);
    financeiro = fin && financeiroDoPeriodo(fin, painel.periodo.chave);
    real = calcularReal(
      dados,
      painel,
      await getGa4Totais(painel.periodo.inicio, painel.corte),
      financeiro && { gasto: financeiro.atual.gasto, cpa: financeiro.cpaMeta, roas: financeiro.roasMeta },
    );
  } catch (e) {
    console.error(e);
  }
  if (!painel) {
    return (
      <section className="state-card">
        <div className="state-icon">!</div>
        <h2>Não foi possível carregar os dados</h2>
        <p>O banco de dados não respondeu. Se o projeto do Supabase estiver pausado, reative-o e recarregue a página.</p>
      </section>
    );
  }

  const p = painel;
  const f = financeiro;
  const investido = f?.serie.reduce((s, x) => s + x.gasto, 0) ?? 0;
  const investidoSem = f?.serie.reduce((s, x) => s + x.gastoSem, 0) ?? 0;
  const per = p.periodo;
  const ehMes = per.tipo === 'mes';
  const evolucaoTitulo = { dia: 'Dia a dia', semana: 'Semana a semana', mes: 'Mês a mês' }[p.granularidade];

  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">{p.ehAtual ? `Até ${dataBR(p.hoje)}` : ehMes ? 'Mês fechado' : 'Período fechado'}</p>
          <h2>
            Vendas {dePeriodo(per).split(' ')[0]} <span>{nomeCurto(per)}</span>
          </h2>
          <p className="lead">
            Quanto a loja vendeu, quanto isso custou em anúncio e quanto falta para a meta.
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
            <p className="eyebrow">Resumo {ehMes ? 'do mês' : 'do período'}</p>
            <h2 id="t-resumo">Principais números</h2>
          </div>
          <span className="caption">
            {legendaComparacao(p)}
          </span>
        </div>
        <p className="kpi-grupo">Loja</p>
        <Kpis painel={p} />
        {f && (
          <>
            <p className="kpi-grupo">Anúncios da Meta</p>
            <KpisAnuncio f={f} />
          </>
        )}
      </section>

      <section className="section" aria-labelledby="t-dia">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">{evolucaoTitulo} {dePeriodo(per)}</p>
            <h2 id="t-dia">Vendas × investimento em anúncios</h2>
          </div>
          <span className="caption">Investimento e compras vêm da conta de anúncios da Meta · investimento com imposto</span>
        </div>
        <VendasPorDia key={per.chave} dias={p.evolucao} granularidade={p.granularidade} empateRoas={financeiro?.empateRoas ?? null} />
      </section>

      <section className="section" aria-labelledby="t-meta">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Meta</p>
            <h2 id="t-meta">Meta e previsão de faturamento</h2>
          </div>
        </div>
        <SimulacaoProvider>
          <div className="meta-sim">
            <article className="card">
              <CardHeading cor="var(--mint)" titulo="Meta de vendas" nota={notaMeta(p)} />
              <Meta painel={p} />
            </article>
            {real && <Simulador real={real} nota={notaSimulador(p)} />}
          </div>
        </SimulacaoProvider>
      </section>

      <section className="section" aria-labelledby="t-12m">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Tendência</p>
            <h2 id="t-12m">{per.tipo === 'ano' ? `Os 12 meses de ${per.chave}` : 'Últimos 12 meses'}</h2>
          </div>
          <span className="caption">Faturamento = total do pedido menos o frete</span>
        </div>
        <div className="chart-grid">
          <article className="card span-3">
            <CardHeading cor="var(--blue)" titulo="Faturamento por mês" nota={`Total no período: ${moeda(p.serie.reduce((s, x) => s + x.faturamento, 0))}`} />
            <div className="chart-wrap">
              <MonthlyBars id="fat" cor="#5f7bea" formato="moeda" dados={p.serie.map((s) => ({ rotulo: s.rotulo, valor: s.faturamento, destaque: s.destaque }))} />
            </div>
          </article>
        </div>
        <div className="chart-grid two" style={{ marginTop: 14 }}>
          <article className="card">
            <CardHeading cor="var(--violet)" titulo="Pedidos por mês" nota={`${inteiro(p.serie.reduce((s, x) => s + x.pedidos, 0))} pedidos`} />
            <div className="chart-wrap short">
              <MonthlyBars id="ped" cor="#8b68df" formato="inteiro" dados={p.serie.map((s) => ({ rotulo: s.rotulo, valor: s.pedidos, destaque: s.destaque }))} />
            </div>
          </article>
          <article className="card">
            <CardHeading cor="var(--mint)" titulo="Ticket médio por mês" nota="Faturamento ÷ pedidos" />
            <div className="chart-wrap short">
              <MonthlyBars id="tkt" cor="#22a77c" formato="moeda" dados={p.serie.map((s) => ({ rotulo: s.rotulo, valor: s.ticket, destaque: s.destaque }))} />
            </div>
          </article>
        </div>
        {f && <div className="chart-grid two" style={{ marginTop: 14 }}>
          <article className="card">
            <CardHeading cor="var(--blue)" titulo="Investimento por mês" nota={`Total: ${rs(investido)}${investido > investidoSem ? ` (sem imposto ${rs(investidoSem)})` : ''}`} />
            <div className="chart-wrap short">
              <MonthlyBars id="inv" cor="#5f7bea" corImposto="#b9c6ff" formato="moeda" dados={f.serie.map((s) => ({ rotulo: s.rotulo, valor: s.gasto, semImposto: s.gastoSem, destaque: per.meses.includes(s.mes) }))} />
            </div>
            {investido > investidoSem && (
              <div className="chart-legend">
                <span><i style={{ background: '#5f7bea' }} /> gasto em anúncio</span>
                <span><i style={{ background: '#b9c6ff' }} /> imposto da Meta</span>
              </div>
            )}
          </article>
          <article className="card">
            <CardHeading
              cor="var(--mint)"
              titulo="ROAS da Meta por mês"
              nota={`com imposto · cheia = empate ${dec(f.empateRoas)} · tracejada = alvo ${dec(f.alvo.roas)}`}
            />
            <div className="chart-wrap short">
              <MonthlyBars
                id="roas"
                cor="#22a77c"
                formato="decimal"
                dados={f.serie.map((s) => ({
                  rotulo: s.rotulo,
                  valor: s.roas ?? 0,
                  semImposto: s.roasSem,
                  destaque: per.meses.includes(s.mes),
                  cor: s.roas == null ? '#9aa3b5' : f.empateRoas && s.roas < f.empateRoas ? '#db6c66' : f.alvo.roas && s.roas < f.alvo.roas ? '#d69027' : '#22a77c',
                }))}
                linhas={[
                  ...(f.empateRoas ? [{ valor: f.empateRoas, cor: '#bd384e' }] : []),
                  ...(f.alvo.roas ? [{ valor: f.alvo.roas, cor: '#11875d', tracejada: true }] : []),
                ]}
              />
            </div>
            <div className="chart-legend">
              <span><i style={{ background: '#db6c66' }} /> abaixo do empate</span>
              <span><i style={{ background: '#d69027' }} /> entre empate e alvo</span>
              <span><i style={{ background: '#22a77c' }} /> acima do alvo</span>
            </div>
          </article>
        </div>}
      </section>

      <section className="section" aria-labelledby="t-mix">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Detalhes {dePeriodo(per)}</p>
            <h2 id="t-mix">Como a loja vendeu</h2>
          </div>
        </div>
        <div className="chart-grid">
          <article className="card">
            <CardHeading cor="#009ee3" titulo="Formas de pagamento" nota="por faturamento" />
            <Donut
              dados={p.pagamentos}
              cores={coresPagamento(p.pagamentos.map((d) => d.nome).concat('Outros'))}
              formato="moeda"
              centro={moedaCurta(p.pagamentos.reduce((s, d) => s + d.valor, 0))}
              centroLegenda="faturado"
            />
          </article>
          <article className="card">
            <CardHeading cor="#f26b3a" titulo="Tipo de envio" nota="por pedidos" />
            <Donut
              dados={p.envios}
              cores={coresEnvio(p.envios.map((d) => d.nome).concat('Outros'))}
              formato="inteiro"
              centro={inteiro(p.envios.reduce((s, d) => s + d.valor, 0))}
              centroLegenda="pedidos"
            />
          </article>
          <article className="card span-3-md">
            <CardHeading cor="var(--violet)" titulo="Top 5 produtos" nota="peças vendidas" />
            <TopProdutos painel={p} />
          </article>
        </div>
      </section>

    </>
  );
}

/** Mesmas contas da aba Financeiro: ROAS de empate, investimento, CPA e ROAS dos anúncios. */
function financeiroDoPeriodo(fin: DadosFinanceiro, periodo: string) {
  try {
    return calcularFinanceiro(fin, periodo);
  } catch (e) {
    console.error('[financeiro do período]', e);
    return null;
  }
}

function legendaComparacao(p: Painel) {
  const ant = p.anterior;
  if (!p.ehAtual) return `Comparado ${aPeriodo(ant)}`;
  if (ant.tipo === 'mes') return `Comparado a 1–${Number(p.corteAnterior.slice(8, 10))} de ${nomeCurto(ant)} (mesmo período)`;
  return `Comparado ${aPeriodo(ant)} até ${dataBR(p.corteAnterior).slice(0, 5)} (mesmo período)`;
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

const KPI_INFO = {
  faturamento: { titulo: 'Faturamento', cor: 'var(--blue)', fmt: moeda },
  pedidos: { titulo: 'Pedidos', cor: 'var(--violet)', fmt: inteiro },
  ticket: { titulo: 'Ticket médio', cor: 'var(--mint)', fmt: moeda },
  produtos: { titulo: 'Peças vendidas', cor: 'var(--amber)', fmt: inteiro },
} as const;

function Kpis({ painel }: { painel: Painel }) {
  return (
    <div className="kpi-grid">
      {painel.kpis.map((k) => {
        const info = KPI_INFO[k.chave];
        const dir = k.delta == null || Math.abs(k.delta) < 0.05 ? 'flat' : k.delta > 0 ? 'up' : 'down';
        return (
          <article key={k.chave} className="kpi-card" style={{ ['--tint' as string]: info.cor }}>
            <div className="kpi-label">
              <span className="metric-dot" />
              {info.titulo}
            </div>
            <div className="kpi-value">{info.fmt(k.valor)}</div>
            <div className={`kpi-delta ${dir}`}>
              <strong>
                {k.delta == null ? '—' : `${k.delta > 0 ? '▲' : k.delta < 0 ? '▼' : ''} ${pct(Math.abs(k.delta))}`}
              </strong>
              <span>antes: {info.fmt(k.anterior)}</span>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function TopProdutos({ painel }: { painel: Painel }) {
  const max = painel.topProdutos[0]?.valor ?? 0;
  if (!max) return <div className="empty">Nenhuma peça vendida neste mês.</div>;
  return (
    <ol className="rank-list">
      {painel.topProdutos.map((t, i) => (
        <li key={t.nome}>
          <div className="rank-top">
            <span title={t.nome}>
              <em>{i + 1}</em>
              {t.nome}
            </span>
            <b>{inteiro(t.valor)} {t.valor === 1 ? 'peça' : 'peças'}</b>
          </div>
          <div className="rank-bar">
            <i style={{ width: `${(t.valor / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function Meta({ painel }: { painel: Painel }) {
  const { meta } = painel;
  const r = 80;
  const c = 2 * Math.PI * r;
  const frac = Math.min(meta.pct, 100) / 100;
  const atingida = meta.pct >= 100;
  return (
    <div className="goal-layout">
      <div className="goal-ring">
        <svg width="190" height="190" viewBox="0 0 190 190" aria-hidden="true">
          <circle cx="95" cy="95" r={r} fill="none" stroke="var(--surface-3)" strokeWidth="14" />
          <circle
            cx="95"
            cy="95"
            r={r}
            fill="none"
            stroke={atingida ? 'var(--success)' : 'var(--mint)'}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={`${c * frac} ${c}`}
          />
        </svg>
        <div className="center">
          <strong>{pct(meta.pct, 0)}</strong>
          <span>da meta</span>
        </div>
      </div>
      <div className="goal-facts">
        <div><span>Vendido</span><b>{moeda(meta.valor)}</b></div>
        <div>
          <span>{atingida ? 'Acima da meta' : 'Falta'}</span>
          <b className={atingida ? 'ok' : ''}>{moeda(Math.abs(meta.alvo - meta.valor))}</b>
        </div>
        {painel.ehAtual && (
          <div>
            <span>Projeção {painel.periodo.tipo === 'mes' ? 'do mês' : 'do período'}</span>
            <b className={meta.projecao >= meta.alvo ? 'ok' : ''}>{moeda(meta.projecao)}</b>
          </div>
        )}
        {painel.periodo.tipo === 'mes' && <PrevistoNaMeta alvo={meta.alvo} />}
      </div>
      {painel.periodo.tipo === 'mes' ? (
        <MetaEditor key={painel.periodo.chave} mes={painel.periodo.chave} rotuloMes={nomeMes(painel.periodo.chave)} valor={meta.alvo} />
      ) : (
        <p className="goal-hint">A meta do período é a soma das metas de cada mês. Para mudar, escolha um mês no seletor.</p>
      )}
    </div>
  );
}

function notaSimulador(p: Painel) {
  const nome = nomeCurto(p.periodo);
  const real = p.periodo.tipo !== 'mes'
    ? `O real é a média mensal do período (${nome}).`
    : p.ehAtual ? `O real de ${nome} vai até hoje e cresce a cada sincronização.` : `O real é o resultado final de ${nome}.`;
  return `${real} CPA e ROAS reais contam só as compras que a Meta atribui aos anúncios. A simulação não é salva.`;
}

function notaMeta({ meta, periodo }: Painel) {
  if (periodo.tipo !== 'mes') return `Soma de ${meta.meses} metas mensais: ${moeda(meta.alvo)}`;
  if (meta.definida) return `Meta: ${moeda(meta.alvo)}`;
  if (meta.herdadaDe) return `Mesma meta de ${rotuloMesCurto(meta.herdadaDe)}`;
  return 'Meta padrão';
}

const rs = (v: number) => moeda(v);
const dec = (v: number | null) => (v == null ? '—' : numeroBR(v));

type Chip = 'up' | 'down' | 'flat' | 'warn';

function KpisAnuncio({ f }: { f: Financeiro }) {
  const a = f.atual;
  const deltaGasto = f.ant.gasto ? ((a.gasto - f.ant.gasto) / f.ant.gasto) * 100 : null;
  const vendasMeta = a.compras ?? 0;
  // Só mostra a linha "sem imposto" quando houve imposto no período
  const sem = (texto: string) => (a.gasto > a.gastoSem ? texto : null);
  const cards: { id: string; titulo: string; cor: string; valor: string; sem?: string | null; chip: string; tipo: Chip; nota: string; info?: ReactNode }[] = [
    {
      id: 'gasto',
      titulo: 'Investimento na Meta',
      cor: 'var(--blue)',
      valor: rs(a.gasto),
      sem: sem(rs(a.gastoSem)),
      chip: deltaGasto == null ? '—' : `${deltaGasto > 0 ? '▲' : deltaGasto < 0 ? '▼' : ''} ${pct(Math.abs(deltaGasto))}`,
      tipo: 'flat',
      nota: `antes: ${rs(f.ant.gasto)}`,
    },
    {
      id: 'cpa',
      titulo: 'Custo por venda (CPA)',
      cor: 'var(--violet)',
      valor: f.cpaMeta == null ? '—' : rs(f.cpaMeta),
      sem: f.cpaMetaSem == null ? null : sem(rs(f.cpaMetaSem)),
      chip:
        f.cpaMeta == null ? (a.gasto ? 'Sem compras' : 'Sem anúncio')
          : f.lucroCpa! < 0 ? 'Prejuízo'
          : `Lucro ~${numeroBR(f.lucroCpa!, 0)}%`,
      tipo: f.cpaMeta == null ? (a.gasto ? 'down' : 'flat') : f.lucroCpa! < 0 ? 'down' : f.lucroCpa! >= f.premissas.lucroDesejado ? 'up' : 'warn',
      nota: `empate: ${f.empateCpa > 0 ? rs(f.empateCpa) : '—'}`,
      info: (
        <>
          <b>Responde: quanto custou, em anúncio, cada venda que veio da Meta?</b>
          <span>
            Investimento com imposto ÷ vendas que o pixel da Meta registrou ({inteiro(vendasMeta)} {vendasMeta === 1 ? 'venda' : 'vendas'} no mês).
          </span>
          <ul>
            <li>
              <b>Lucro:</b> numa venda vinda do anúncio, o que sobra depois da peça, das taxas, da embalagem, do frete e do
              anúncio, em % do valor da venda. Ainda faltam os custos fixos.
            </li>
            <li>
              <b>Empate:</b> o máximo que dá para pagar por venda sem perder dinheiro. Acima dele, o anúncio dá prejuízo.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'roas',
      titulo: 'ROAS',
      cor: 'var(--mint)',
      valor: dec(f.roasMeta),
      sem: f.roasMetaSem == null ? null : sem(dec(f.roasMetaSem)),
      chip:
        f.roasMeta == null ? 'Sem anúncio'
          : f.alvo.roas && f.roasMeta >= f.alvo.roas ? 'Acima do alvo'
          : f.empateRoas && f.roasMeta >= f.empateRoas ? 'Acima do empate'
          : 'Abaixo do empate',
      tipo:
        f.roasMeta == null ? 'flat'
          : f.alvo.roas && f.roasMeta >= f.alvo.roas ? 'up'
          : f.empateRoas && f.roasMeta >= f.empateRoas ? 'warn'
          : 'down',
      nota: `empate: ${dec(f.empateRoas)} · alvo: ${dec(f.alvo.roas)}`,
    },
  ];
  return (
    <div className="kpi-grid tres">
      {cards.map((k) => (
        <article key={k.titulo} className="kpi-card" style={{ ['--tint' as string]: k.cor }}>
          <div className="kpi-label">
            <span className="metric-dot" />
            {k.titulo}
            {k.info && (
              <Info id={`info-${k.id}`} rotulo={`O que é ${k.titulo}`} lado="fim">
                {k.info}
              </Info>
            )}
          </div>
          <div className="kpi-value">{k.valor}</div>
          {k.sem && <div className="kpi-sem">sem imposto: {k.sem}</div>}
          <div className={`kpi-delta ${k.tipo}`}>
            <strong>{k.chip}</strong>
            <span>{k.nota}</span>
          </div>
        </article>
      ))}
    </div>
  );
}
