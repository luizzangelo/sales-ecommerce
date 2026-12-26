import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { io } from 'next/cache';
import { Info } from '@/components/Info';
import { Masthead } from '@/components/Masthead';
import { PeriodPicker, RefreshButton } from '@/components/Controls';
import { Donut, MonthlyBars } from '@/components/Charts';
import { CustosFixosEditor, PremissasEditor, type Campo } from '@/components/FinanceiroEditores';
import { getFinanceiroData } from '@/lib/financeiro-data';
import { calcularFinanceiro, type Financeiro } from '@/lib/financeiro';
import { dataBR, inteiro, moeda, pct } from '@/lib/format';
import { aPeriodo, dePeriodo, nomeCurto } from '@/lib/periodo';
import { numeroBR } from '@/lib/numero';

export const metadata: Metadata = { title: 'Financeiro & Marketing · Usenanô' };

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

export default function FinanceiroPage({ searchParams }: Props) {
  return (
    <div className="app-shell">
      <Masthead destaque="Financeiro" aba="financeiro" />
      <main>
        <Suspense fallback={<Carregando />}>
          <Conteudo searchParams={searchParams} />
        </Suspense>
      </main>
      <footer>
        <span>Usenanô · Loja Integrada · Meta Ads</span>
        <span>CPA e ROAS da Meta contam só as vendas que o pixel viu; o custo por cliente nova usa todas as vendas da loja.</span>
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

const rs = (v: number) => moeda(v);
const dec = (v: number | null) => (v == null ? '—' : numeroBR(v));

async function Conteudo({ searchParams }: Props) {
  const sp = await searchParams;
  await io();
  const mesParam = typeof sp.mes === 'string' ? sp.mes : undefined;

  let f: Financeiro | null = null;
  try {
    f = calcularFinanceiro(await getFinanceiroData(), mesParam);
  } catch (e) {
    console.error(e);
  }
  if (!f) {
    return (
      <section className="state-card">
        <div className="state-icon">!</div>
        <h2>Não foi possível carregar os dados</h2>
        <p>O banco de dados não respondeu. Se o projeto do Supabase estiver pausado, reative-o e recarregue a página.</p>
      </section>
    );
  }

  const per = f.periodo;
  const ehMes = per.tipo === 'mes';
  const oPeriodo = ehMes ? 'o mês' : 'o período';
  const temVendas = f.atual.n > 0;
  const investido = f.serie.reduce((s, x) => s + x.gasto, 0);
  const investidoSem = f.serie.reduce((s, x) => s + x.gastoSem, 0);

  return (
    <>
      <section className="page-hero">
        <div>
          <p className="eyebrow">
            {f.ehAtual ? `Até ${dataBR(f.hoje)} · ${ehMes ? 'mês' : 'período'} em andamento` : ehMes ? 'Mês fechado' : 'Período fechado'}
          </p>
          <h2>
            Financeiro {dePeriodo(per).split(' ')[0]} <span>{nomeCurto(per)}</span>
          </h2>
          <p className="lead">
            Quanto sobra de cada venda, até quanto dá para pagar por venda no anúncio e se {oPeriodo} deu lucro, juntando a
            Loja Integrada e a conta de anúncios da Meta.
          </p>
        </div>
        <div className="hero-actions">
          <PeriodPicker tipo={per.tipo} atual={per.chave} opcoes={f.opcoes} equivalentes={f.equivalentes} />
          <RefreshButton />
        </div>
      </section>

      <AlertaMei f={f} />

      <section className="section" aria-labelledby="t-resumo">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Resumo {ehMes ? 'do mês' : 'do período'}</p>
            <h2 id="t-resumo">Anúncio e resultado</h2>
          </div>
          <span className="caption">Comparado {aPeriodo(f.anterior)}{f.atual.gasto > f.atual.gastoSem && ' · anúncio com o imposto da Meta'}</span>
        </div>
        <Kpis f={f} />
      </section>

      {temVendas ? (
        <section className="section" aria-labelledby="t-empate">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">Conta de cada venda</p>
              <h2 id="t-empate">Empate e alvo</h2>
            </div>
            <span className="caption">
              Base: ticket e custos {dePeriodo(per)} ({inteiro(f.atual.n)} {f.atual.n === 1 ? 'pedido' : 'pedidos'})
            </span>
          </div>
          <div className="chart-grid">
            <article className="card">
              <CardHeading cor="var(--blue)" titulo="Para onde vai cada venda" nota="média por pedido" />
              <div className="table-scroll">
                <table className="data-table compact">
                  <thead>
                    <tr><th>Item</th><th className="num">R$</th><th className="num">% do ticket</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><b>Ticket médio</b> <span className="muted">(sem frete)</span></td>
                      <td className="num"><b>{numeroBR(f.atual.ticket)}</b></td>
                      <td className="num">100%</td>
                    </tr>
                    {f.custos.map((c) => (
                      <tr key={c.nome}>
                        <td>{c.nome}</td>
                        <td className="num neg">− {numeroBR(c.valor)}</td>
                        <td className="num muted">{pct(c.pct)}</td>
                      </tr>
                    ))}
                    <tr className={f.atual.mcPedido >= 0 ? 'row-good' : 'row-bad'}>
                      <td><b>Sobra para o anúncio e o lucro</b></td>
                      <td className="num"><b>{numeroBR(f.atual.mcPedido)}</b></td>
                      <td className="num"><b>{pct(f.atual.mcPct)}</b></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </article>

            <article className="card">
              <CardHeading cor="var(--mint)" titulo="Até quanto pagar por venda" nota="lucro sobre a venda" />
              <div className="table-scroll flush">
                <table className="data-table compact alvos-table">
                  <thead>
                    <tr><th>Cenário</th><th className="num">CPA máx.</th><th className="num">ROAS mín.</th></tr>
                  </thead>
                  <tbody>
                    {f.alvos.map((a) => (
                      <tr key={a.nome} className={a.seu ? 'row-soft' : undefined}>
                        <td>
                          <span className="metric-dot" style={{ ['--tint' as string]: corLucro(a.lucro) }} />
                          &nbsp; {a.nome}
                          {a.seu && ' · seu alvo'}
                        </td>
                        <td className="num">
                          <b>{a.cpa > 0 ? rs(a.cpa) : '—'}</b>
                          {f.fatorImposto > 1 && a.cpa > 0 && <small className="sem-imposto">no&nbsp;Gerenciador: {rs(a.cpa / f.fatorImposto)}</small>}
                        </td>
                        <td className="num">
                          <b>{dec(a.roas)}</b>
                          {f.fatorImposto > 1 && a.roas != null && <small className="sem-imposto">no&nbsp;Gerenciador: {dec(a.roas * f.fatorImposto)}</small>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Regua f={f} />
            </article>

            <article className="card span-3-md">
              <CardHeading cor="var(--violet)" titulo={`Pedidos para empatar ${ehMes ? 'no mês' : 'no período'}`} nota="custo fixo + anúncio" />
              <PedidosEmpate f={f} />
            </article>
          </div>
        </section>
      ) : (
        <section className="section">
          <div className="state-card">
            <h2>Nenhuma venda {dePeriodo(per).replace(/^de /, 'em ').replace(/^do /, 'no ')}</h2>
            <p>Sem pedidos não há como calcular a sobra por venda. Escolha outro período.</p>
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="t-12m">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Tendência</p>
            <h2 id="t-12m">Últimos 12 meses de anúncio</h2>
          </div>
          <span className="caption">
            {f.semAnuncio.length ? `Sem anúncio no ar: ${f.semAnuncio.join(', ')}` : 'Anúncio no ar em todos os meses'}
          </span>
        </div>
        <div className="chart-grid">
          <article className="card span-3">
            <CardHeading
              cor="var(--mint)"
              titulo="ROAS da Meta por mês"
              nota={`com imposto · linha cheia = empate (${dec(f.empateRoas)}) · tracejada = alvo de ${numeroBR(f.premissas.lucroDesejado, 0)}% (${dec(f.alvo.roas)})`}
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
        </div>
        <div className="chart-grid two" style={{ marginTop: 14 }}>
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
            <CardHeading cor="var(--violet)" titulo="Custo por cliente nova" nota="anúncio com imposto ÷ clientes que compraram pela 1ª vez (inclui orgânico)" />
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
        <div className="chart-grid">
          <article className="card span-3">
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
        </div>
      </section>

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

      <section className="section" aria-labelledby="t-config">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Configuração</p>
            <h2 id="t-config">Custos e premissas</h2>
          </div>
        </div>
        <div className="chart-grid">
          <article className="card">
            <CardHeading cor="var(--cyan)" titulo="Custos fixos do mês" nota="editáveis" />
            <CustosFixosEditor fixos={f.fixosLista} />
          </article>
          <article className="card span-2">
            <CardHeading cor="var(--primary)" titulo="Premissas por venda" nota="mudou uma taxa? o painel recalcula tudo" />
            <PremissasEditor campos={CAMPOS} valores={f.premissas} comRegime />
            <p className="hint">
              Imposto da Meta: vale para os gastos de janeiro de 2026 em diante. São 12,15% (PIS/Cofins 9,25% + ISS 2,9%)
              cobrados por dentro: R$ 100 de anúncio viram R$ 113,83.
            </p>
          </article>
        </div>
      </section>
    </>
  );
}

const CAMPOS: Campo[] = [
  { chave: 'cartao', rotulo: 'Cartão (Mercado Pago, até 2x)', suf: '%' },
  { chave: 'pix', rotulo: 'Pix', suf: '%' },
  { chave: 'li', rotulo: 'Taxa Loja Integrada', suf: '%' },
  { chave: 'embalagem', rotulo: 'Embalagem e brinde', pre: 'R$', suf: 'por pedido' },
  { chave: 'motoboy', rotulo: 'Ajuda no motoboy', pre: 'R$', suf: 'por entrega' },
  { chave: 'freteGratis', rotulo: 'Frete grátis pago pela loja', pre: 'R$', suf: 'por pedido' },
  { chave: 'lucroDesejado', rotulo: 'Lucro desejado', suf: '% da venda', casas: 0 },
  { chave: 'impostoMeta', rotulo: 'Imposto da Meta', suf: '% do gasto' },
];

function corLucro(l: number) {
  return l <= 0 ? 'var(--coral)' : l < 15 ? 'var(--amber)' : l < 20 ? 'var(--mint)' : 'var(--success)';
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

function AlertaMei({ f }: { f: Financeiro }) {
  if (f.premissas.regime !== 'mei') return null;
  const { faturamento, limite, ano } = f.mei;
  if (faturamento < limite * 0.8) return null;
  const passou = faturamento > limite;
  return (
    <div className={`alert${passou ? '' : ' soft'}`} role="note">
      <b>{passou ? 'Atenção ao limite do MEI' : 'Perto do limite do MEI'}</b>
      <span>
        Faturamento de {ano} no site: {rs(faturamento)} · limite do MEI: {rs(limite)}.{' '}
        {passou
          ? 'Confirme com o contador. Se virar Simples, troque o imposto nas premissas e o painel recalcula.'
          : `Faltam ${rs(limite - faturamento)} para o limite do ano.`}
      </span>
    </div>
  );
}

type Chip = 'up' | 'down' | 'flat' | 'warn';

function Kpis({ f }: { f: Financeiro }) {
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
    {
      id: 'lucro',
      titulo: f.ehAtual ? 'Lucro estimado até agora' : f.periodo.tipo === 'mes' ? 'Lucro estimado do mês' : 'Lucro estimado do período',
      cor: 'var(--amber)',
      valor: rs(a.lucro),
      sem: sem(rs(a.lucroSem)),
      chip: a.s.receita ? `${pct((a.lucro / a.s.receita) * 100)} da receita` : '—',
      tipo: a.lucro >= 0 ? 'up' : 'down',
      nota: `antes: ${rs(f.ant.lucro)}`,
      info: (
        <>
          <b>Responde: quanto sobrou no mês depois de pagar tudo?</b>
          <span>
            Margem de todos os pedidos − anúncio com imposto − custos fixos{f.ehAtual ? ` ${f.periodo.tipo === 'mes' ? 'do mês inteiro' : 'de cada mês até agora'}` : ''}.
          </span>
          <ul>
            <li><b>% da receita:</b> de cada R$ 100 vendidos, quanto ficou.</li>
            <li><b>Antes:</b> o lucro do mês anterior.</li>
          </ul>
          <span>
            Conta todas as vendas, não só as do anúncio, por isso costuma ser maior que o lucro do CPA.
          </span>
        </>
      ),
    },
  ];
  return (
    <div className="kpi-grid">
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

function Regua({ f }: { f: Financeiro }) {
  const r = f.regua;
  return (
    <div className="ruler">
      <div className="ruler-top">
        <span>Onde ficou o CPA {dePeriodo(f.periodo)}</span>
        <b>
          {f.cpaMeta == null ? 'sem compras na Meta' : rs(f.cpaMeta)}
          {f.cpaMetaSem != null && f.cpaMeta! > f.cpaMetaSem && <small> (sem imposto {rs(f.cpaMetaSem)})</small>}
        </b>
      </div>
      <div
        className="ruler-bar"
        style={{
          background: `linear-gradient(90deg, var(--success) 0 ${r.a20}%, var(--mint) ${r.a20}% ${r.a10}%, var(--amber) ${r.a10}% ${r.empate}%, var(--coral) ${r.empate}% 100%)`,
        }}
      >
        {r.marca != null && <span className="ruler-mark" style={{ left: `${r.marca}%` }} aria-hidden="true" />}
      </div>
      <div className="ruler-scale">
        <span>R$ 0</span>
        <span>lucro 20% · 10%</span>
        <span>empate {rs(f.empateCpa)}</span>
        <span>{rs(r.max)}</span>
      </div>
    </div>
  );
}

function PedidosEmpate({ f }: { f: Financeiro }) {
  const precisa = f.pedidosEmpate;
  const teve = f.atual.n;
  const escala = Math.max(precisa ?? 0, teve, 1);
  return (
    <div>
      {precisa == null ? (
        <p className="muted">A venda média não cobre os custos variáveis: não há número de pedidos que empate.</p>
      ) : (
        <>
          <div className="big-number">
            <b>{inteiro(precisa)}</b>
            <span>
              pedidos pagam tudo · {nomeCurto(f.periodo)} {f.ehAtual ? 'tem até agora' : 'teve'}{' '}
              <b className={teve >= precisa ? 'ok' : 'bad'}>{inteiro(teve)}</b>
            </span>
          </div>
          <div className="progress" aria-hidden="true">
            <i style={{ width: `${(teve / escala) * 100}%` }} />
            <span style={{ left: `${(precisa / escala) * 100}%` }} />
          </div>
          <p className="hint">
            Marca = {inteiro(precisa)} pedidos{teve ? ` (${pct((precisa / teve) * 100, 0)} do que foi vendido)` : ''}
            {f.pedidosEmpateSem != null && f.pedidosEmpateSem !== precisa && ` · sem imposto: ${inteiro(f.pedidosEmpateSem)}`}
          </p>
        </>
      )}
      <div className="goal-facts" style={{ marginTop: 16 }}>
        <div>
          <span>Custos fixos{f.atual.meses > 1 ? ` (${f.atual.meses} meses)` : ''}</span>
          <b>{rs(f.fixosPeriodo)}</b>
        </div>
        <div>
          <span>Anúncio na Meta</span>
          <b>
            {rs(f.atual.gasto)}
            {f.atual.gasto > f.atual.gastoSem && <small className="sem-imposto">sem imposto: {rs(f.atual.gastoSem)}</small>}
          </b>
        </div>
        <div><span>Sobra por pedido</span><b>{rs(f.atual.mcPedido)}</b></div>
      </div>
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
