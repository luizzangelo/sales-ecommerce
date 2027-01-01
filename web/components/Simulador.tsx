'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { Info } from '@/components/Info';
import { inteiro, moeda, pct } from '@/lib/format';
import { lerNumero, numeroBR } from '@/lib/numero';
import type { RealDoMes } from '@/lib/simulador';

type Campo = 'investimento' | 'cps' | 'ticket' | 'conversao' | 'quebra';
type Valores = Record<Campo, string>;

/** Ponto de partida: os valores da planilha de previsão. Nada é salvo. */
const PLANILHA: Valores = { investimento: '4.000,00', cps: '0,50', ticket: '110,00', conversao: '1,20', quebra: '95' };
/** A planilha divide o mês sempre por 30 */
const DIAS = 30;

function simular(v: Valores) {
  const n = (c: Campo) => Math.max(0, lerNumero(v[c]) ?? 0);
  const investimento = n('investimento');
  const visitas = n('cps') ? investimento / n('cps') : 0;
  const pedidos = (visitas * n('conversao')) / 100;
  const bruto = pedidos * n('ticket');
  const faturamento = (bruto * n('quebra')) / 100;
  return {
    investimento, visitas, pedidos, bruto, faturamento,
    cpa: pedidos ? investimento / pedidos : null,
    roas: investimento ? bruto / investimento : null,
  };
}

const Contexto = createContext<{ valores: Valores; mudar: (v: Valores) => void } | null>(null);

function useSimulacao() {
  const c = useContext(Contexto);
  if (!c) throw new Error('Use dentro de SimulacaoProvider');
  return c;
}

/** Guarda os valores digitados, usados pelo simulador e pelo card da meta. */
export function SimulacaoProvider({ children }: { children: ReactNode }) {
  const [valores, mudar] = useState(PLANILHA);
  return <Contexto value={{ valores, mudar }}>{children}</Contexto>;
}

/** Linha do card da meta: quanto dela a simulação alcança. */
export function PrevistoNaMeta({ alvo }: { alvo: number }) {
  const { faturamento } = simular(useSimulacao().valores);
  return (
    <div>
      <span>Previsto no simulador</span>
      <b className={alvo > 0 && faturamento >= alvo ? 'ok' : ''}>
        {moeda(faturamento)}{alvo > 0 && ` · ${pct((faturamento / alvo) * 100, 0)}`}
      </b>
    </div>
  );
}

const ou = (v: number | null, f: (v: number) => string) => (v == null ? '—' : f(v));
const porcento = (v: number) => pct(v, 2);
const umaCasa = (v: number) => (v > 0 && v < 10 ? numeroBR(v, 1) : inteiro(v));

function Real({ valor, fonte }: { valor: string; fonte: string }) {
  return <div className="sim-real"><span>Real: <b>{valor}</b></span><small>{fonte}</small></div>;
}

type Quadro = { titulo: string; valor: string; conta: string; real: string; fonte: string; cor?: string; destaque?: boolean };

function Quadros({ itens, classe }: { itens: Quadro[]; classe: string }) {
  return (
    <div className={`sim-quadros ${classe}`}>
      {itens.map((q) => (
        <div key={q.titulo} className={q.destaque ? 'destaque' : undefined}>
          <div className="sim-rotulo"><span className="metric-dot" style={{ ['--tint' as string]: q.cor ?? 'var(--blue)' }} />{q.titulo}</div>
          <strong>{q.valor}</strong>
          <span className="sim-conta">{q.conta}</span>
          <Real valor={q.real} fonte={q.fonte} />
        </div>
      ))}
    </div>
  );
}

const LOJA = 'Loja Integrada';
const GA = 'Google Analytics';
const META = 'Meta Ads';

export function Simulador({ real: r, nota }: { real: RealDoMes; nota: string }) {
  const { valores, mudar } = useSimulacao();
  const s = simular(valores);
  const perda = s.bruto - s.faturamento;

  const campos: { id: Campo; titulo: string; antes?: string; depois?: string; casas: number; real: string; fonte: string; info?: string }[] = [
    { id: 'investimento', titulo: 'Investimento', antes: 'R$', casas: 2, real: ou(r.investimento, moeda), fonte: `${META}, com imposto` },
    { id: 'cps', titulo: 'CPS', antes: 'R$', casas: 2, real: ou(r.cps, moeda), fonte: `${META} ÷ ${GA}`, info: 'Custo por sessão: quanto custa cada visita. Faixas de mercado da planilha: R$ 0,35 menor, R$ 0,58 médio e R$ 0,75 alto.' },
    { id: 'ticket', titulo: 'Ticket médio', antes: 'R$', casas: 2, real: ou(r.ticket, moeda), fonte: LOJA },
    { id: 'conversao', titulo: 'Conversão', depois: '%', casas: 2, real: ou(r.conversao, porcento), fonte: GA, info: 'De cada 100 visitas, quantas viram pedido. Faixas de mercado da planilha: 1% menor, 1,4% médio e 2,1% alto.' },
    { id: 'quebra', titulo: 'Quebra', depois: '%', casas: 0, real: ou(r.quebra, (v) => pct(v, 0)), fonte: LOJA, info: 'Quanto do faturamento bruto fica depois dos cancelamentos. Digitar 95% significa perder 5%.' },
  ];

  const mes: Quadro[] = [
    { titulo: 'Visitas', valor: inteiro(s.visitas), conta: 'investimento ÷ CPS', real: ou(r.visitas, inteiro), fonte: GA },
    { titulo: 'Pedidos no mês', valor: inteiro(s.pedidos), conta: 'visitas × conversão', real: inteiro(r.pedidos), fonte: `${LOJA} · ${inteiro(r.pedidosValidos)} sem cancelados` },
    { titulo: 'CPA', valor: ou(s.cpa, moeda), conta: 'investimento ÷ pedidos', real: ou(r.cpa, moeda), fonte: META },
    { titulo: 'ROAS', valor: ou(s.roas, (v) => numeroBR(v)), conta: 'bruto ÷ investimento', real: ou(r.roas, (v) => numeroBR(v)), fonte: META },
    { titulo: 'Faturamento bruto', valor: moeda(s.bruto), conta: 'pedidos × ticket médio', real: moeda(r.bruto), fonte: LOJA },
    { titulo: 'Faturamento real', valor: moeda(s.faturamento), conta: `bruto × quebra · perde ${moeda(perda)}`, real: moeda(r.faturamento), fonte: LOJA, cor: 'var(--mint)', destaque: true },
  ];
  const dia: Quadro[] = [
    { titulo: 'Investimento', valor: moeda(s.investimento / DIAS), conta: 'por dia', real: ou(r.porDia.investimento, moeda), fonte: META },
    { titulo: 'Visitas', valor: inteiro(s.visitas / DIAS), conta: 'por dia', real: ou(r.porDia.visitas, inteiro), fonte: GA },
    { titulo: 'Pedidos', valor: umaCasa(s.pedidos / DIAS), conta: 'por dia', real: umaCasa(r.porDia.pedidos), fonte: LOJA },
    { titulo: 'Faturamento real', valor: moeda(s.faturamento / DIAS), conta: 'por dia', real: moeda(r.porDia.faturamento), fonte: LOJA, cor: 'var(--mint)' },
  ];

  return (
    <article className="card sim">
      <div className="card-heading">
        <div><span className="metric-dot" style={{ ['--tint' as string]: 'var(--primary)' }} /><h3>Simulador de faturamento</h3></div>
        <button type="button" className="sim-voltar" onClick={() => mudar(PLANILHA)}>Voltar aos valores da planilha</button>
      </div>
      <p className="sim-intro">Preencha os cinco campos e o resto é calculado. Em letras pequenas, o que aconteceu de verdade.</p>
      <div className="sim-campos">
        {campos.map((c) => (
          <div key={c.id}>
            <div className="sim-rotulo">
              <span className="metric-dot" style={{ ['--tint' as string]: 'var(--amber)' }} />
              <label htmlFor={`sim-${c.id}`}>{c.titulo}</label>
              {c.info && <Info id={`sim-info-${c.id}`} rotulo={`O que é ${c.titulo}`} lado="fim"><span>{c.info}</span></Info>}
            </div>
            <div className="goal-field">
              {c.antes && <span>{c.antes}</span>}
              <input
                id={`sim-${c.id}`}
                inputMode="decimal"
                autoComplete="off"
                value={valores[c.id]}
                onChange={(e) => mudar({ ...valores, [c.id]: e.target.value })}
                onFocus={(e) => e.target.select()}
                onBlur={() => {
                  const n = Math.max(0, lerNumero(valores[c.id]) ?? 0);
                  mudar({ ...valores, [c.id]: numeroBR(n, Number.isInteger(n) ? c.casas : 2) });
                }}
              />
              {c.depois && <span>{c.depois}</span>}
            </div>
            <Real valor={c.real} fonte={c.fonte} />
          </div>
        ))}
      </div>
      <h4 className="sim-titulo">Previsão do mês</h4>
      <Quadros itens={mes} classe="mes" />
      <h4 className="sim-titulo">Previsão por dia</h4>
      <Quadros itens={dia} classe="dia" />
      <p className="sim-nota">{nota}</p>
    </article>
  );
}
