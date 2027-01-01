'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

export type Aba = 'vendas' | 'clientes' | 'analytics' | 'financeiro' | 'estoque';

const ABAS: { id: Aba; rotulo: string; href: string }[] = [
  { id: 'vendas', rotulo: 'Vendas', href: '/' },
  { id: 'clientes', rotulo: 'Clientes', href: '/clientes' },
  { id: 'analytics', rotulo: 'Analytics', href: '/analytics' },
  { id: 'financeiro', rotulo: 'Financeiro', href: '/financeiro' },
  { id: 'estoque', rotulo: 'Estoque', href: '/estoque' },
];

function Nav({ ativa, mes }: { ativa: Aba; mes?: string | null }) {
  return (
    <nav className="tabs" aria-label="Abas do painel">
      {ABAS.map((a) => {
        return (
          <Link
            key={a.id}
            href={mes ? `${a.href}?mes=${encodeURIComponent(mes)}` : a.href}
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

/** Abas do topo; mantém o período escolhido (mês, trimestre, semestre ou ano) ao trocar de aba. */
export function Tabs({ ativa }: { ativa: Aba }) {
  const params = useSearchParams();
  return <Nav ativa={ativa} mes={params.get('mes')} />;
}

/** Mesmas abas sem o mês: aparece enquanto a URL ainda não foi lida. */
export function TabsFixas({ ativa }: { ativa: Aba }) {
  return <Nav ativa={ativa} />;
}
