import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { io } from 'next/cache';
import { Masthead } from '@/components/Masthead';
import { CustosPecasTabela } from '@/components/CustosPecasTabela';
import { EstoqueTabela } from '@/components/EstoqueTabela';
import { PremissasEditor } from '@/components/FinanceiroEditores';
import { getEstoque, getFinanceiroData } from '@/lib/financeiro-data';
import { calcularCustos, calcularEstoque, type Custos, type Estoque } from '@/lib/financeiro';
import { inteiro, moeda, pct } from '@/lib/format';
import { nomeMes, rotuloMesCurto } from '@/lib/metrics';
import { numeroBR } from '@/lib/numero';

export const metadata: Metadata = { title: 'Custos das peças · Usenanô' };

type Props = { searchParams: Promise<{ [k: string]: string | string[] | undefined }> };

export default function CustosPage({ searchParams }: Props) {
  return (
    <div className="app-shell">
      <Masthead destaque="Custos das peças" aba="financeiro" />
      <main>
        <Suspense
          fallback={
            <section aria-label="Carregando">
              <div className="loading-line"><span /></div>
              <div className="skeleton-block" />
            </section>
          }
        >
          <Conteudo searchParams={searchParams} />
        </Suspense>
      </main>
      <footer>
        <span>Usenanô · Loja Integrada</span>
        <span>O site não muda: o custo corrigido vale só para as contas do painel.</span>
      </footer>
    </div>
  );
}

async function Conteudo({ searchParams }: Props) {
  const sp = await searchParams;
  await io();
  const mesParam = typeof sp.mes === 'string' ? sp.mes : undefined;

  let c: Custos | null = null;
  let estoque: Estoque | null = null;
  try {
    const [dados, pecas] = await Promise.all([
      getFinanceiroData(),
      getEstoque().catch((e) => {
        console.error('[estoque]', e);
        return null;
      }),
    ]);
    c = calcularCustos(dados, mesParam);
    if (pecas) estoque = calcularEstoque(dados, pecas, c.mes);
  } catch (e) {
    console.error(e);
  }
  if (!c) {
    return (
      <section className="state-card">
        <div className="state-icon">!</div>
        <h2>Não foi possível carregar os dados</h2>
        <p>O banco de dados não respondeu. Recarregue a página em instantes.</p>
      </section>
    );
  }

  const voltar = mesParam ? `/financeiro?mes=${c.mes}` : '/financeiro';
  const e = c.efeitoAjuste;
  const kpis = [
    { titulo: 'Peças para revisar', cor: 'var(--coral)', valor: inteiro(c.revisarN), nota: 'custo suspeito ou em branco' },
    { titulo: 'Faturamento dessas peças', cor: 'var(--amber)', valor: moeda(c.receitaRevisar), nota: `${pct(c.pctRevisar)} do faturamento de 12 meses` },
    { titulo: 'Metade das vendas vem de', cor: 'var(--blue)', valor: `${inteiro(c.n50)} peças`, nota: `${inteiro(c.n80)} peças fazem 80%` },
    { titulo: 'Margem bruta (12 meses)', cor: 'var(--mint)', valor: pct(c.margemBruta12), nota: 'com os custos que o painel usa hoje' },
  ];

  return (
    <>
      <section className="page-hero">
        <div>
          <Link href={voltar} className="back-link">← Financeiro &amp; Marketing</Link>
          <p className="eyebrow" style={{ marginTop: 8 }}>
            {rotuloMesCurto(c.inicio)} a {rotuloMesCurto(c.mes)} · {inteiro(c.totalProdutos)} produtos vendidos
          </p>
          <h2>
            Corrija só as peças que <span>pesam na conta</span>
          </h2>
          <p className="lead">
            {inteiro(c.n50)} peças fazem metade do faturamento e {inteiro(c.n80)} fazem 80%. Começando pelas primeiras da
            lista, poucos minutos deixam o lucro bem mais perto do real. O resto fica coberto pelo ajuste geral.
          </p>
        </div>
      </section>

      <section className="section">
        <div className="kpi-grid">
          {kpis.map((k) => (
            <article key={k.titulo} className="kpi-card" style={{ ['--tint' as string]: k.cor }}>
              <div className="kpi-label"><span className="metric-dot" />{k.titulo}</div>
              <div className="kpi-value">{k.valor}</div>
              <div className="kpi-delta flat"><span>{k.nota}</span></div>
            </article>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="chart-grid">
          <article className="card">
            <CardHeading cor="var(--primary)" titulo="Como o custo de cada peça é escolhido" />
            <ol className="steps">
              <li><em>1</em><span><b>Custo real que você digitou aqui.</b> Vale para todo o histórico da peça.</span></li>
              <li><em>2</em><span><b>Se não tiver, custo do sistema + ajuste geral.</b> Cobre frete do fornecedor, aviamentos e perdas.</span></li>
              <li><em>3</em><span><b>Sem custo no sistema: preço ÷ {numeroBR(c.premissas.divisorSemCusto, 1)}.</b> Para a peça não aparecer com 100% de margem.</span></li>
            </ol>
          </article>

          <article className="card">
            <CardHeading cor="var(--amber)" titulo="Ajuste geral" nota="para as peças que você não corrigir" />
            <PremissasEditor
              colunas={1}
              rotuloBotao="Salvar ajuste"
              valores={c.premissas}
              campos={[
                { chave: 'ajusteCusto', rotulo: 'Somar a todo custo cadastrado', pre: '+', suf: '%', casas: 0 },
                { chave: 'markupSuspeito', rotulo: 'Markup acima de quanto é suspeito', suf: '× o custo', casas: 1 },
              ]}
            />
            <p className="hint">
              {e.aplicado
                ? `Com +${numeroBR(e.pct, 0)}%, a margem bruta de ${nomeMes(c.mes)} fica em ${pct(e.margemCom)} (sem ajuste: ${pct(e.margemSem)}) e o CPA de empate em ${moeda(e.empateCom)} (sem ajuste: ${moeda(e.empateSem)}).`
                : `Com +${numeroBR(e.pct, 0)}%, a margem bruta de ${nomeMes(c.mes)} cairia de ${pct(e.margemSem)} para ${pct(e.margemCom)}, e o CPA de empate de ${moeda(e.empateSem)} para ${moeda(e.empateCom)}.`}
            </p>
          </article>

          <article className="card span-3-md">
            <CardHeading cor="var(--coral)" titulo="O que o painel achou" nota="12 meses" />
            <div className="goal-facts">
              <div><span><span className="pill warn">Suspeita</span> markup acima de {numeroBR(c.premissas.markupSuspeito, 1)}×</span><b>{inteiro(c.contagens.suspeita)}</b></div>
              <div><span><span className="pill bad">Sem custo</span> aparece com margem cheia</span><b>{inteiro(c.contagens.semCusto)}</b></div>
              <div><span><span className="pill info">Custo mudou</span> custo diferente entre pedidos</span><b>{inteiro(c.contagens.mudou)}</b></div>
              <div><span><span className="pill warn">Margem baixa</span> markup abaixo de 1,5×</span><b>{inteiro(c.contagens.baixa)}</b></div>
            </div>
          </article>
        </div>
      </section>

      <section className="section">
        <CustosPecasTabela
          key={c.mes}
          linhas={c.linhas.map((l) => ({
            chave: l.chave,
            nome: l.nome,
            pecas: l.pecas,
            preco: l.preco,
            custoSistema: l.custoSistema,
            minC: l.minC,
            maxC: l.maxC,
            markup: l.markup,
            real: l.real,
            base: l.base,
            situacao: l.situacao,
            revisar: l.revisar,
            flags: l.flags,
            url: l.url,
            linkDireto: l.linkDireto,
          }))}
          contagens={c.contagens}
        />
      </section>

      <section className="section">
        {estoque ? (
          <EstoqueTabela estoque={estoque} />
        ) : (
          <article className="card">
            <p className="caption">Não foi possível carregar o estoque agora. Recarregue a página em instantes.</p>
          </article>
        )}
      </section>
    </>
  );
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
