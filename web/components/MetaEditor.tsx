'use client';

import { useState, useTransition } from 'react';
import { salvarMeta } from '@/app/actions';

const formatar = (v: number) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Aceita "12000", "12.000", "12.000,50", "12000,5" e "R$ 12.000". */
function lerValor(texto: string): number | null {
  let s = texto.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

type Props = { mes: string; rotuloMes: string; valor: number };

export function MetaEditor({ mes, rotuloMes, valor }: Props) {
  const [texto, setTexto] = useState(formatar(valor));
  const [salvo, setSalvo] = useState(valor);
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [salvando, start] = useTransition();

  const digitado = lerValor(texto);
  const mudou = digitado !== null && digitado !== salvo;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (digitado === null) {
      setMensagem({ texto: 'Digite um valor maior que zero.', erro: true });
      return;
    }
    start(async () => {
      const r = await salvarMeta(mes, digitado);
      setMensagem({ texto: r.mensagem, erro: !r.ok });
      if (r.ok) {
        setSalvo(digitado);
        setTexto(formatar(digitado));
      }
    });
  }

  return (
    <form className="goal-editor" onSubmit={enviar}>
      <label htmlFor={`meta-${mes}`}>Meta de {rotuloMes}</label>
      <div className="goal-input">
        <div className="goal-field">
          <span>R$</span>
          <input
            id={`meta-${mes}`}
            inputMode="decimal"
            autoComplete="off"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setMensagem(null);
            }}
            onFocus={(e) => e.target.select()}
          />
        </div>
        <button type="submit" disabled={salvando || !mudou}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
      {mensagem && (
        <p className={`goal-msg${mensagem.erro ? ' error' : ''}`} role="status">
          {mensagem.texto}
        </p>
      )}
    </form>
  );
}
