'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { dispararAtualizacao, recarregarPainel, statusAtualizacao } from '@/app/actions';

type Opcao = { valor: string; rotulo: string };

export function MonthPicker({ opcoes, atual }: { opcoes: Opcao[]; atual: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const caminho = usePathname();
  const [pending, start] = useTransition();

  return (
    <div className="native-select" aria-busy={pending}>
      <select
        aria-label="Mês"
        value={atual}
        onChange={(e) => {
          const p = new URLSearchParams(params.toString());
          if (e.target.value === opcoes[0]?.valor) p.delete('mes');
          else p.set('mes', e.target.value);
          start(() => router.push(p.size ? `${caminho}?${p}` : caminho, { scroll: false }));
        }}
      >
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.rotulo}
          </option>
        ))}
      </select>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="m5 8 5 5 5-5" />
      </svg>
    </div>
  );
}

export function RefreshButton() {
  const [rodando, setRodando] = useState(false);
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  async function atualizar() {
    setRodando(true);
    setMensagem(null);
    const r = await dispararAtualizacao();
    if (!r.ok) {
      setRodando(false);
      setMensagem({ texto: r.mensagem, erro: r.mensagem.startsWith('Não') });
      return;
    }
    setMensagem({ texto: r.mensagem });

    const limite = Date.now() + 8 * 60 * 1000;
    timer.current = setInterval(async () => {
      const s = await statusAtualizacao(r.desde).catch(() => null);
      if (s?.status === 'ok' && s.fim) {
        clearInterval(timer.current!);
        await recarregarPainel();
        setRodando(false);
        setMensagem({ texto: 'Dados atualizados agora.' });
      } else if (s?.status === 'erro') {
        clearInterval(timer.current!);
        setRodando(false);
        setMensagem({ texto: 'A atualização falhou. Veja o log no GitHub Actions.', erro: true });
      } else if (Date.now() > limite) {
        clearInterval(timer.current!);
        setRodando(false);
        setMensagem({ texto: 'Ainda processando; recarregue a página em alguns minutos.' });
      }
    }, 10000);
  }

  return (
    <>
      <button
        type="button"
        className={`refresh-button${rodando ? ' loading' : ''}`}
        onClick={atualizar}
        disabled={rodando}
      >
        <svg className="refresh-icon" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M16 6V2.5m0 0h-3.5M16 2.5l-2.2 2.2a6 6 0 1 0 1.7 6" />
        </svg>
        <span>{rodando ? 'Atualizando…' : 'Atualizar dados'}</span>
      </button>
      {mensagem && (
        <span className={`refresh-msg${mensagem.erro ? ' error' : ''}`} role="status">
          {mensagem.texto}
        </span>
      )}
    </>
  );
}
