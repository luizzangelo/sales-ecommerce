'use client';

import { useState, useTransition } from 'react';
import { salvarCustosFixos, salvarPremissas } from '@/app/financeiro/actions';
import type { CustoFixo, Premissas } from '@/lib/financeiro-data';
import { lerNumero, numeroBR } from '@/lib/numero';

type Msg = { texto: string; erro?: boolean } | null;

export type Campo = {
  chave: keyof Premissas;
  rotulo: string;
  pre?: string;
  suf?: string;
  casas?: number;
};

function Mensagem({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p className={`goal-msg${msg.erro ? ' error' : ''}`} role="status">
      {msg.texto}
    </p>
  );
}

/** Campos de premissas (taxas, embalagem, lucro desejado…) com um botão de salvar. */
export function PremissasEditor({
  campos,
  valores,
  comRegime = false,
  colunas = 3,
  rotuloBotao = 'Salvar premissas',
}: {
  campos: Campo[];
  valores: Premissas;
  comRegime?: boolean;
  colunas?: number;
  rotuloBotao?: string;
}) {
  const inicial = () =>
    Object.fromEntries(campos.map((c) => [c.chave, numeroBR(Number(valores[c.chave]), c.casas ?? 2)])) as Record<string, string>;
  const [textos, setTextos] = useState(inicial);
  const [regime, setRegime] = useState(valores.regime);
  const [aliquota, setAliquota] = useState(numeroBR(valores.aliquotaSimples));
  const [msg, setMsg] = useState<Msg>(null);
  const [salvando, start] = useTransition();

  const mudou =
    campos.some((c) => lerNumero(textos[c.chave]) !== Number(valores[c.chave])) ||
    (comRegime && (regime !== valores.regime || lerNumero(aliquota) !== valores.aliquotaSimples));

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const dados: Partial<Premissas> = {};
    for (const c of campos) {
      const v = lerNumero(textos[c.chave]);
      if (v === null) {
        setMsg({ texto: `Confira o campo "${c.rotulo}".`, erro: true });
        return;
      }
      (dados as Record<string, number>)[c.chave] = v;
    }
    if (comRegime) {
      dados.regime = regime;
      const a = lerNumero(aliquota);
      if (a === null) {
        setMsg({ texto: 'Confira a alíquota do Simples.', erro: true });
        return;
      }
      dados.aliquotaSimples = a;
    }
    start(async () => {
      const r = await salvarPremissas(dados);
      setMsg({ texto: r.mensagem, erro: !r.ok });
    });
  }

  return (
    <form onSubmit={enviar}>
      <div className="field-grid" style={{ ['--cols' as string]: colunas }}>
        {campos.map((c) => (
          <label key={c.chave} className="field">
            <span>{c.rotulo}</span>
            <span className="goal-field">
              {c.pre && <span>{c.pre}</span>}
              <input
                inputMode="decimal"
                autoComplete="off"
                value={textos[c.chave]}
                onChange={(e) => {
                  setTextos({ ...textos, [c.chave]: e.target.value });
                  setMsg(null);
                }}
                onFocus={(e) => e.target.select()}
              />
              {c.suf && <span>{c.suf}</span>}
            </span>
          </label>
        ))}
      </div>
      <div className="form-footer">
        {comRegime ? (
          <div className="regime">
            <span className="field-label">Imposto</span>
            <div className="segmented" role="group" aria-label="Regime de imposto">
              <button type="button" aria-pressed={regime === 'mei'} onClick={() => setRegime('mei')}>
                MEI (fixo)
              </button>
              <button type="button" aria-pressed={regime === 'simples'} onClick={() => setRegime('simples')}>
                Simples
              </button>
            </div>
            {regime === 'simples' && (
              <label className="goal-field small">
                <input
                  aria-label="Alíquota do Simples"
                  inputMode="decimal"
                  value={aliquota}
                  onChange={(e) => {
                    setAliquota(e.target.value);
                    setMsg(null);
                  }}
                />
                <span>% da venda</span>
              </label>
            )}
          </div>
        ) : (
          <span />
        )}
        <button type="submit" className="primary-btn" disabled={salvando || !mudou}>
          {salvando ? 'Salvando…' : rotuloBotao}
        </button>
      </div>
      {comRegime && regime === 'simples' && (
        <p className="hint">No Simples, tire o DAS do MEI da lista de custos fixos.</p>
      )}
      <Mensagem msg={msg} />
    </form>
  );
}

type LinhaFixa = { nome: string; valor: string };

/** Lista editável de custos fixos do mês. */
export function CustosFixosEditor({ fixos }: { fixos: CustoFixo[] }) {
  const inicial = () => fixos.map((f) => ({ nome: f.nome, valor: numeroBR(f.valor) }));
  const [linhas, setLinhas] = useState<LinhaFixa[]>(inicial);
  const [msg, setMsg] = useState<Msg>(null);
  const [salvando, start] = useTransition();

  const total = linhas.reduce((s, l) => s + (lerNumero(l.valor) ?? 0), 0);
  const mudou = JSON.stringify(linhas) !== JSON.stringify(inicial());

  const editar = (i: number, campo: keyof LinhaFixa, v: string) => {
    setLinhas(linhas.map((l, j) => (j === i ? { ...l, [campo]: v } : l)));
    setMsg(null);
  };

  function salvar() {
    const lista: { nome: string; valor: number }[] = [];
    for (const l of linhas) {
      if (!l.nome.trim() && !l.valor.trim()) continue;
      const v = lerNumero(l.valor);
      if (!l.nome.trim() || v === null || v < 0) {
        setMsg({ texto: 'Cada custo precisa de nome e valor.', erro: true });
        return;
      }
      lista.push({ nome: l.nome, valor: v });
    }
    start(async () => {
      const r = await salvarCustosFixos(lista);
      setMsg({ texto: r.mensagem, erro: !r.ok });
    });
  }

  return (
    <div>
      <div className="fixed-list">
        {linhas.map((l, i) => (
          <div key={i} className="fixed-row">
            <input
              aria-label="Nome do custo"
              value={l.nome}
              placeholder="Nome do custo"
              onChange={(e) => editar(i, 'nome', e.target.value)}
            />
            <span className="fixed-value">
              <span>R$</span>
              <input
                aria-label={`Valor de ${l.nome || 'novo custo'}`}
                inputMode="decimal"
                value={l.valor}
                placeholder="0,00"
                onChange={(e) => editar(i, 'valor', e.target.value)}
              />
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Remover ${l.nome || 'custo'}`}
              onClick={() => setLinhas(linhas.filter((_, j) => j !== i))}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>
            </button>
          </div>
        ))}
        <div className="fixed-total">
          <b>Total fixo</b>
          <b>{total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</b>
        </div>
      </div>
      <button type="button" className="dashed-btn" onClick={() => setLinhas([...linhas, { nome: '', valor: '' }])}>
        + Adicionar custo (pró-labore, aluguel…)
      </button>
      {mudou && (
        <button type="button" className="primary-btn wide" onClick={salvar} disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar custos fixos'}
        </button>
      )}
      <Mensagem msg={msg} />
    </div>
  );
}
