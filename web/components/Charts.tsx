'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type Formato = 'moeda' | 'inteiro' | 'decimal';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('pt-BR');

const dec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmt = (f: Formato, v: number) =>
  f === 'moeda' ? brl.format(v) : f === 'decimal' ? dec.format(v) : int.format(Math.round(v));
const fmtCurto = (f: Formato, v: number) =>
  f === 'moeda'
    ? v >= 10000 ? `R$ ${compact.format(v)}` : brl0.format(v)
    : f === 'decimal' ? dec.format(v) : int.format(Math.round(v));

export const PALETA = ['#5f7bea', '#8b68df', '#22a77c', '#d69027', '#db6c66', '#2a9dbb', '#9aa3b5'];

type Ponto = { rotulo: string; valor: number; destaque?: boolean; cor?: string; /** Texto do tooltip (padrão: rotulo) */ dica?: string; /** O mesmo valor sem o imposto da Meta */ semImposto?: number | null };
type Linha = { valor: number; cor: string; tracejada?: boolean };

type FormaBarra = { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: unknown };

/** Coluna com a parte do imposto da Meta em tom claro no topo. */
export function ColunaComImposto({ x = 0, y = 0, width = 0, height = 0, fill, total, sem, corImposto, opacidade = 1 }: FormaBarra & {
  total: number;
  sem: number;
  corImposto: string;
  opacidade?: number;
}) {
  if (!(height > 0) || !(total > 0)) return null;
  const r = Math.min(6, width / 2, height);
  const imposto = height * Math.max(0, 1 - sem / total);
  const contorno = `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
  const topo = Math.min(r, imposto);
  return (
    <g fillOpacity={opacidade}>
      <path d={contorno} fill={fill} />
      {imposto > 0 && (
        <path
          d={`M${x},${y + imposto}V${y + topo}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + topo}V${y + imposto}Z`}
          fill={corImposto}
        />
      )}
    </g>
  );
}

export function MonthlyBars({
  dados,
  cor,
  formato,
  id,
  linhas = [],
  corImposto,
}: {
  dados: Ponto[];
  cor: string;
  formato: Formato;
  id: string;
  /** Linhas de referência (ex.: ROAS de empate e alvo). */
  linhas?: Linha[];
  /** Mostra a diferença entre `valor` e `semImposto` nesta cor, no topo da coluna. */
  corImposto?: string;
}) {
  const max = Math.max(...dados.map((d) => d.valor), ...linhas.map((l) => l.valor), 0);
  const cores = [...new Set([cor, ...dados.map((d) => d.cor ?? cor)])];
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={dados} margin={{ top: 24, right: 4, left: 4, bottom: 0 }}>
        <defs>
          {cores.map((c, i) => (
            <linearGradient key={c} id={`g-${id}-${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={c} stopOpacity={1} />
              <stop offset="100%" stopColor={c} stopOpacity={0.35} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 4" />
        <XAxis dataKey="rotulo" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={6} tickMargin={8} />
        <YAxis hide domain={[0, max * 1.15 || 1]} />
        <Tooltip
          cursor={{ fill: 'var(--surface-3)', radius: 6 } as never}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as Ponto;
            const temImposto = d.semImposto != null && d.semImposto !== d.valor;
            return (
              <div className="chart-tooltip">
                <span>{d.dica ?? d.rotulo}</span>
                <strong>{fmt(formato, d.valor)}</strong>
                {temImposto && <span className="linha">sem imposto: {fmt(formato, d.semImposto!)}</span>}
                {temImposto && corImposto && <span className="linha">imposto: {fmt(formato, d.valor - d.semImposto!)}</span>}
              </div>
            );
          }}
        />
        <Bar
          dataKey="valor"
          radius={[6, 6, 2, 2]}
          maxBarSize={38}
          shape={
            corImposto
              ? (b: FormaBarra) => {
                  const d = b.payload as Ponto;
                  return <ColunaComImposto {...b} total={d.valor} sem={d.semImposto ?? d.valor} corImposto={corImposto} />;
                }
              : undefined
          }
        >
          {dados.map((d, i) => (
            <Cell key={i} fill={d.destaque ? d.cor ?? cor : `url(#g-${id}-${cores.indexOf(d.cor ?? cor)})`} />
          ))}
          <LabelList
            dataKey="valor"
            position="top"
            offset={7}
            formatter={(v: unknown) => (Number(v) ? fmtCurto(formato, Number(v)) : '')}
          />
        </Bar>
        {linhas.map((l, i) => (
          <ReferenceLine
            key={i}
            y={l.valor}
            stroke={l.cor}
            strokeWidth={2}
            strokeOpacity={0.7}
            strokeDasharray={l.tracejada ? '6 5' : undefined}
            ifOverflow="extendDomain"
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

type Fatia = { nome: string; valor: number };

export function Donut({
  dados,
  formato,
  centro,
  centroLegenda,
  cores,
}: {
  dados: Fatia[];
  formato: Formato;
  centro: string;
  centroLegenda: string;
  /** Cor fixa por nome da fatia; sem ela, usa a paleta padrão. */
  cores?: Record<string, string>;
}) {
  const total = dados.reduce((s, d) => s + d.valor, 0);
  const fatias = dados.length > 6
    ? [...dados.slice(0, 5), { nome: 'Outros', valor: dados.slice(5).reduce((s, d) => s + d.valor, 0) }]
    : dados;

  if (!total) return <div className="empty">Sem vendas neste mês.</div>;
  const cor = (nome: string, i: number) => cores?.[nome] ?? PALETA[i % PALETA.length];

  return (
    <div className="donut-layout">
      <div className="donut-box">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={fatias}
              dataKey="valor"
              nameKey="nome"
              innerRadius="68%"
              outerRadius="100%"
              paddingAngle={fatias.length > 1 ? 2 : 0}
              cornerRadius={4}
              stroke="none"
              isAnimationActive
            >
              {fatias.map((d, i) => (
                <Cell key={i} fill={cor(d.nome, i)} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <div className="chart-tooltip">
                    <span>{String(payload[0].name)}</span>
                    <strong>
                      {fmt(formato, Number(payload[0].value))} ·{' '}
                      {((Number(payload[0].value) / total) * 100).toFixed(1).replace('.', ',')}%
                    </strong>
                  </div>
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center">
          <strong>{centro}</strong>
          <span>{centroLegenda}</span>
        </div>
      </div>
      <ul className="legend">
        {fatias.map((d, i) => (
          <li key={d.nome}>
            <i style={{ background: cor(d.nome, i) }} />
            <span title={d.nome}>{d.nome}</span>
            <b>
              {((d.valor / total) * 100).toFixed(0)}% · {fmtCurto(formato, d.valor)}
            </b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type SerieAno = { ano: string; cor: string; destaque?: boolean };

/** Uma linha por ano, de janeiro a dezembro. Mês sem dado fica vazio (null). */
export function LinhasPorAno({ dados, series, formato, sufixo = '' }: {
  dados: ({ rotulo: string; dica: string } & Record<string, string | number | null>)[];
  series: SerieAno[];
  formato: Formato;
  sufixo?: string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={dados} margin={{ top: 12, right: 14, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 4" />
        <XAxis dataKey="rotulo" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={6} tickMargin={8} />
        <YAxis width={58} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${compact.format(v)}${sufixo}`} />
        <Tooltip
          content={({ active, payload }) =>
            active && payload?.length ? (
              <div className="chart-tooltip">
                <span>{String(payload[0].payload.dica)}</span>
                {payload.map((p) => (
                  <strong key={String(p.dataKey)}>{String(p.dataKey)}: {fmt(formato, Number(p.value))}{sufixo}</strong>
                ))}
              </div>
            ) : null
          }
        />
        {series.map((l) => (
          <Line
            key={l.ano}
            dataKey={l.ano}
            stroke={l.cor}
            strokeWidth={l.destaque ? 3.5 : 2}
            dot={{ r: l.destaque ? 4 : 3, fill: l.cor, strokeWidth: 0 }}
            activeDot={{ r: 6 }}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
