'use client';

import { useState } from 'react';
import { ColunaComImposto } from '@/components/Charts';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export type Dia = {
  data: string;
  rotulo: string;
  dica: string;
  faturamento: number;
  pedidos: number;
  /** Investimento com o imposto da Meta */
  gasto: number;
  /** Investimento sem o imposto, como no Gerenciador de Anúncios */
  gastoSem: number;
  compras: number;
  roas: number | null;
};

type Visao = 'fi' | 'pc' | 'roas';

type Granularidade = 'dia' | 'semana' | 'mes';

/** 'dia' → por dia, do dia… */
const TEXTO: Record<Granularidade, { por: string; do: string; titulo: string }> = {
  dia: { por: 'por dia', do: 'do dia', titulo: 'Vendas por dia' },
  semana: { por: 'por semana', do: 'da semana', titulo: 'Vendas por semana' },
  mes: { por: 'por mês', do: 'do mês', titulo: 'Vendas por mês' },
};

const COR = {
  faturamento: '#6f87f0',
  gasto: '#f2a93b',
  imposto: '#ffe0a8',
  pedidos: '#9a79e8',
  compras: '#3aa6e0',
  roas: '#2fbf8f',
  empate: '#ef6f86',
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('pt-BR');
const um = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Rótulo curto em reais: 497 · 1,3 mil */
const curto = (v: number) => (v >= 1000 ? `${um.format(v / 1000)} mil` : int.format(Math.round(v)));
const vezes = (v: number) => `${um.format(v)}x`;
const eixo = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
/** Marcas do eixo: 750 · 2,25 mil */
const curtoEixo = (v: number) => (v >= 1000 ? `${eixo.format(v / 1000)} mil` : int.format(v));

/** Teto do eixo com folga para o rótulo do ponto mais alto. */
function teto(max: number) {
  if (max <= 0) return 1;
  const alvo = max * 1.18;
  const base = 10 ** Math.floor(Math.log10(alvo));
  // Tetos que divididos em 4 dão marcas redondas
  return [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((f) => f * base >= alvo)! * base;
}

const marcas = (t: number) => [0, t / 4, t / 2, (t * 3) / 4, t];

type Serie = {
  chave: keyof Dia;
  nome: string;
  cor: string;
  fmt: (v: number) => string;
  fmtTooltip: (v: number) => string;
  eixo: 'esq' | 'dir';
  tipo: 'area' | 'linha' | 'coluna';
};

const SERIES: Record<Visao, Serie[]> = {
  // Colunas = investimento (eixo da esquerda) · linha = faturamento (eixo da direita)
  fi: [
    { chave: 'gasto', nome: 'Investimento em anúncios', cor: COR.gasto, fmt: curto, fmtTooltip: brl.format, eixo: 'esq', tipo: 'coluna' },
    { chave: 'faturamento', nome: 'Faturamento', cor: COR.faturamento, fmt: curto, fmtTooltip: brl.format, eixo: 'dir', tipo: 'linha' },
  ],
  pc: [
    { chave: 'pedidos', nome: 'Pedidos na loja', cor: COR.pedidos, fmt: int.format, fmtTooltip: int.format, eixo: 'esq', tipo: 'area' },
    { chave: 'compras', nome: 'Compras atribuídas à Meta', cor: COR.compras, fmt: int.format, fmtTooltip: int.format, eixo: 'esq', tipo: 'linha' },
  ],
  roas: [
    { chave: 'roas', nome: 'ROAS do dia', cor: COR.roas, fmt: vezes, fmtTooltip: vezes, eixo: 'esq', tipo: 'area' },
  ],
};

type RotuloProps = {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: unknown;
  index?: number;
};

export function VendasPorDia({
  dias,
  granularidade,
  empateRoas,
}: {
  dias: Dia[];
  granularidade: Granularidade;
  empateRoas: number | null;
}) {
  const [visao, setVisao] = useState<Visao>('fi');
  const t = TEXTO[granularidade];
  const visoes: { valor: Visao; rotulo: string }[] = [
    { valor: 'fi', rotulo: 'Faturamento × Investimento' },
    { valor: 'pc', rotulo: 'Pedidos × Compras (Meta)' },
    { valor: 'roas', rotulo: `ROAS ${t.por}` },
  ];
  const series = SERIES[visao].map((s) => (s.chave === 'roas' ? { ...s, nome: `ROAS ${t.do}` } : s));
  const n = dias.length;
  const raio = n > 16 ? 3 : 4;

  // Domínio de cada eixo; em Pedidos × Compras os dois dividem o mesmo eixo
  const maxDe = (s: Serie) => Math.max(0, ...dias.map((d) => Number(d[s.chave] ?? 0)));
  const dominio = { esq: 1, dir: 1 };
  // Colunas ocupam até ~2/3 da altura, deixando a linha por cima delas
  for (const s of series) dominio[s.eixo] = Math.max(dominio[s.eixo], maxDe(s) * (s.tipo === 'coluna' ? 1.45 : 1));
  if (visao === 'roas' && empateRoas) dominio.esq = Math.max(dominio.esq, empateRoas);
  dominio.esq = teto(dominio.esq);
  dominio.dir = teto(dominio.dir);

  // Altura relativa de cada ponto: o rótulo da linha de cima vai acima, o da de baixo, abaixo
  const altura = (s: Serie, i: number) => Number(dias[i][s.chave] ?? 0) / dominio[s.eixo];
  const acima = (s: Serie, i: number) => {
    const outra = series.find((o) => o !== s);
    if (!outra || outra.tipo === 'coluna') return true;
    const a = altura(s, i);
    const b = altura(outra, i);
    return a > b || (a === b && s === series[0]);
  };

  // Em meses longos, mostra o rótulo em dias alternados (sempre no último e no pico)
  const picos = new Map(series.map((s) => [s.chave, dias.reduce((m, d, i) => (Number(d[s.chave] ?? 0) > Number(dias[m][s.chave] ?? 0) ? i : m), 0)]));
  const essencial = (s: Serie, i: number) => n <= 16 || i === n - 1 || i === picos.get(s.chave);
  const visivel = (s: Serie, i: number) => essencial(s, i) || (n - 1 - i) % 2 === 0;

  const rotulo = (s: Serie, { x, y, value, index = 0 }: RotuloProps) => {
    if (value == null || !visivel(s, index)) return null;
    const v = Number(value);
    if (!v) return null;
    const cima = acima(s, index);
    return (
      <text
        x={Number(x)}
        y={Number(y) + (cima ? -11 : 19)}
        textAnchor="middle"
        className={essencial(s, index) ? 'ponto-rotulo' : 'ponto-rotulo opcional'}
        style={{ fill: s.cor }}
      >
        {s.fmt(v)}
      </text>
    );
  };

  // Coluna: valor dentro, no pé da coluna (longe da linha); se ela for baixa demais, logo acima
  const rotuloColuna = (s: Serie, { x, y, width, height, value, index = 0 }: RotuloProps) => {
    if (value == null || !visivel(s, index)) return null;
    const v = Number(value);
    if (!v) return null;
    const dentro = Number(height) >= 22;
    return (
      <text
        x={Number(x) + Number(width) / 2}
        y={dentro ? Number(y) + Number(height) - 8 : Number(y) - 6}
        textAnchor="middle"
        className={`${essencial(s, index) ? 'ponto-rotulo' : 'ponto-rotulo opcional'}${dentro ? ' na-coluna' : ''}`}
        style={{ fill: dentro ? '#4a2f00' : s.cor }}
      >
        {s.fmt(v)}
      </text>
    );
  };

  const soma = (k: 'faturamento' | 'pedidos' | 'gasto' | 'gastoSem' | 'compras') => dias.reduce((t, d) => t + d[k], 0);
  const fat = soma('faturamento');
  const gasto = soma('gasto');
  const gastoSem = soma('gastoSem');
  const temImposto = gasto > gastoSem;
  const resumo =
    visao === 'fi'
      ? `${brl0.format(fat)} vendidos · ${brl0.format(gasto)} investidos${temImposto ? ` (sem imposto ${brl0.format(gastoSem)})` : ''}`
      : visao === 'pc'
        ? `${int.format(soma('pedidos'))} pedidos · ${int.format(soma('compras'))} compras atribuídas à Meta`
        : gasto > 0
          ? `ROAS no período: ${vezes(fat / gasto)}${temImposto ? ` (sem imposto ${vezes(fat / gastoSem)})` : ''}${empateRoas ? ` · empate: ${vezes(empateRoas)}` : ''}`
          : 'Sem investimento em anúncios neste período';
  const descricao =
    visao === 'fi'
      ? 'Colunas = investimento com imposto (escala da esquerda) · linha = faturamento (escala da direita).'
      : visao === 'pc'
        ? 'Pedidos reais da loja e compras que a Meta atribui aos anúncios.'
        : `Faturamento ${t.do} ÷ investimento ${t.do}, com imposto. Abaixo da linha de empate, o anúncio não se pagou.`;

  return (
    <article className="card daily-card">
      <div className="daily-head">
        <div>
          <div className="card-heading" style={{ marginBottom: 4 }}>
            <div>
              <span className="metric-dot" style={{ ['--tint' as string]: series[0].cor }} />
              <h3>{t.titulo}</h3>
            </div>
          </div>
          <p className="daily-desc">{descricao}</p>
          <p className="daily-resumo">{resumo}</p>
        </div>
        <label className="daily-metrica">
          <span>Métrica</span>
          <div className="native-select">
            <select value={visao} onChange={(e) => setVisao(e.target.value as Visao)}>
              {visoes.map((v) => (
                <option key={v.valor} value={v.valor}>
                  {v.rotulo}
                </option>
              ))}
            </select>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="m5 8 5 5 5-5" />
            </svg>
          </div>
        </label>
      </div>

      <div className="chart-wrap daily-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dias} margin={{ top: 26, right: 8, left: 0, bottom: 4 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.chave} id={`dia-${s.chave}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.cor} stopOpacity={0.32} />
                  <stop offset="100%" stopColor={s.cor} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 4" />
            <XAxis dataKey="rotulo" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={10} tickMargin={10} padding={{ left: 18, right: 18 }} />
            <YAxis
              yAxisId="esq"
              domain={[0, dominio.esq]}
              ticks={marcas(dominio.esq)}
              width={58}
              tickLine={false}
              axisLine={false}
              tick={{ fill: visao === 'fi' ? COR.gasto : undefined }}
              tickFormatter={(v: number) => (visao === 'roas' ? `${eixo.format(v)}x` : visao === 'fi' ? curtoEixo(v) : eixo.format(v))}
            />
            <YAxis
              yAxisId="dir"
              orientation="right"
              domain={[0, dominio.dir]}
              ticks={marcas(dominio.dir)}
              width={visao === 'fi' ? 56 : 8}
              hide={visao !== 'fi'}
              tickLine={false}
              axisLine={false}
              tick={{ fill: COR.faturamento }}
              tickFormatter={(v: number) => curtoEixo(v)}
            />
            <Tooltip
              cursor={visao === 'fi' ? { fill: 'var(--surface-3)', opacity: 0.6 } : { stroke: 'var(--line-strong)', strokeDasharray: '4 4' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as Dia;
                return (
                  <div className="chart-tooltip">
                    <span>{d.dica}</span>
                    {series.map((s) => (
                      <strong key={s.chave}>
                        {s.nome}: {d[s.chave] == null ? '—' : s.fmtTooltip(Number(d[s.chave]))}
                      </strong>
                    ))}
                    {visao === 'fi' && d.gasto > d.gastoSem && <span className="linha">investimento sem imposto: {brl.format(d.gastoSem)}</span>}
                    {visao === 'fi' && d.roas != null && <span className="linha">ROAS {t.do}: {vezes(d.roas)}</span>}
                    {visao !== 'pc' && d.roas != null && d.gasto > d.gastoSem && (
                      <span className="linha">ROAS sem imposto: {vezes(d.faturamento / d.gastoSem)}</span>
                    )}
                  </div>
                );
              }}
            />
            {visao === 'roas' && empateRoas != null && (
              <ReferenceLine
                yAxisId="esq"
                y={empateRoas}
                stroke={COR.empate}
                strokeDasharray="6 5"
                strokeWidth={1.6}
                label={{ value: `Empate ${vezes(empateRoas)}`, position: 'insideTopRight', fill: COR.empate, fontSize: 11, fontWeight: 700 }}
              />
            )}
            {series.map((s) =>
              s.tipo === 'coluna' ? (
                <Bar
                  key={`${visao}-${s.chave}`}
                  yAxisId={s.eixo}
                  dataKey={s.chave}
                  name={s.nome}
                  fill={s.cor}
                  fillOpacity={0.9}
                  radius={[5, 5, 1, 1]}
                  maxBarSize={44}
                  shape={(b: { payload?: unknown }) => {
                    const d = b.payload as Dia;
                    return <ColunaComImposto {...b} total={d.gasto} sem={d.gastoSem} corImposto={COR.imposto} opacidade={0.9} />;
                  }}
                >
                  <LabelList dataKey={s.chave} content={(props) => rotuloColuna(s, props as RotuloProps)} />
                </Bar>
              ) : s.tipo === 'area' ? (
                <Area
                  key={`${visao}-${s.chave}`}
                  yAxisId={s.eixo}
                  type="monotone"
                  dataKey={s.chave}
                  name={s.nome}
                  stroke={s.cor}
                  strokeWidth={3}
                  fill={`url(#dia-${s.chave})`}
                  connectNulls={false}
                  dot={{ r: raio, fill: s.cor, stroke: 'var(--surface)', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: s.cor, stroke: 'var(--surface)', strokeWidth: 2 }}
                >
                  <LabelList dataKey={s.chave} content={(props) => rotulo(s, props as RotuloProps)} />
                </Area>
              ) : (
                <Line
                  key={`${visao}-${s.chave}`}
                  yAxisId={s.eixo}
                  type="monotone"
                  dataKey={s.chave}
                  name={s.nome}
                  stroke={s.cor}
                  strokeWidth={3}
                  dot={{ r: raio, fill: s.cor, stroke: 'var(--surface)', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: s.cor, stroke: 'var(--surface)', strokeWidth: 2 }}
                >
                  <LabelList dataKey={s.chave} content={(props) => rotulo(s, props as RotuloProps)} />
                </Line>
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <ul className="daily-legend">
        {series.map((s) => (
          <li key={s.chave}>
            <i className={s.tipo === 'linha' ? 'traco' : undefined} style={{ background: s.cor }} />
            {s.nome}
          </li>
        ))}
        {visao === 'fi' && temImposto && (
          <li>
            <i style={{ background: COR.imposto }} />
            Imposto da Meta
          </li>
        )}
        {visao === 'roas' && empateRoas != null && (
          <li>
            <i className="tracejado" style={{ borderColor: COR.empate }} />
            ROAS de empate (aba Financeiro)
          </li>
        )}
      </ul>
    </article>
  );
}
