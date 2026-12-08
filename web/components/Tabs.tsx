'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export type Aba = 'vendas' | 'financeiro';

const ABAS: { id: Aba; rotulo: string; href: string }[] = [
  { id: 'vendas', rotulo: 'Vendas', href: '/' },
  { id: 'financeiro', rotulo: 'Financeiro & Marketing', href: '/financeiro' },
];

/** A aba Financeiro é por mês: trimestre, semestre e ano viram o último mês deles. */
function mesParaFinanceiro(valor: string) {
  if (/^\d{4}-\d{2}$/.test(valor)) return valor;
  const r = valor.match(/^(\d{4})(?:-([TS])(\d))?$/);
  if (!r) return null;
  const mes = !r[2] ? 12 : r[2] === 'T' ? Number(r[3]) * 3 : Number(r[3]) * 6;
  return `${r[1]}-${String(mes).padStart(2, '0')}`;
}

function Nav({ ativa, mes }: { ativa: Aba; mes?: string | null }) {
  return (
    <nav className="tabs" aria-label="Abas do painel">
      {ABAS.map((a) => {
        const valor = mes && a.id === 'financeiro' ? mesParaFinanceiro(mes) : mes;
        return (
          <Link
            key={a.id}
            href={valor ? `${a.href}?mes=${valor}` : a.href}
            aria-current={a.id === ativa ? 'page' : undefined}
            className={a.id === ativa ? 'active' : undefined}
          >
            {a.rotulo}
          </Link>
        );
      })}
    </nav>
  );
}

/** Abas do topo; mantém o mês escolhido ao trocar de aba. */
export function Tabs({ ativa }: { ativa: Aba }) {
  const params = useSearchParams();
  return <Nav ativa={ativa} mes={params.get('mes')} />;
}

/** Mesmas abas sem o mês: aparece enquanto a URL ainda não foi lida. */
export function TabsFixas({ ativa }: { ativa: Aba }) {
  return <Nav ativa={ativa} />;
}
