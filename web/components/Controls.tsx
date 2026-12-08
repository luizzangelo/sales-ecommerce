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

type TipoPeriodo = 'mes' | 'trimestre' | 'semestre' | 'ano';

const TIPOS_ROTULO: { valor: TipoPeriodo; rotulo: string }[] = [
  { valor: 'mes', rotulo: 'Mês' },
  { valor: 'trimestre', rotulo: 'Trimestre' },
  { valor: 'semestre', rotulo: 'Semestre' },
  { valor: 'ano', rotulo: 'Ano' },
];

const Seta = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="m5 8 5 5 5-5" />
  </svg>
);

/** Seletor de período em duas partes: o tipo (mês, trimestre…) e qual deles. */
export function PeriodPicker({
  tipo,
  atual,
  opcoes,
  equivalentes,
}: {
  tipo: TipoPeriodo;
  atual: string;
  opcoes: Record<TipoPeriodo, Opcao[]>;
  /** Período de cada tipo que contém o período atual */
  equivalentes: Record<TipoPeriodo, string>;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const caminho = usePathname();
  const [pending, start] = useTransition();

  const ir = (valor: string) => {
    const p = new URLSearchParams(params.toString());
    if (valor === opcoes.mes[0]?.valor) p.delete('mes');
    else p.set('mes', valor);
    start(() => router.push(p.size ? `${caminho}?${p}` : caminho, { scroll: false }));
  };

  return (
    <div className="period-picker" aria-busy={pending}>
      <div className="native-select tipo">
        <select aria-label="Tipo de período" value={tipo} onChange={(e) => ir(equivalentes[e.target.value as TipoPeriodo])}>
          {TIPOS_ROTULO.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.rotulo}
            </option>
          ))}
        </select>
        <Seta />
      </div>
      <div className="native-select">
        <select aria-label="Período" value={atual} onChange={(e) => ir(e.target.value)}>
          {opcoes[tipo].map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </select>
        <Seta />
      </div>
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
