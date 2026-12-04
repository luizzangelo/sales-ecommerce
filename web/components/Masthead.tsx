import { Suspense } from 'react';
import { io } from 'next/cache';
import { getSalesData } from '@/lib/data';
import { dataHoraBR } from '@/lib/format';
import { Borboleta } from './Borboleta';
import { Tabs, TabsFixas, type Aba } from './Tabs';

export function Masthead({ destaque, aba }: { destaque: string; aba: Aba }) {
  return (
    <header className="masthead">
      <div className="brand-lockup">
        <span className="brand-mark" aria-hidden="true">
          <Borboleta />
        </span>
        <div>
          <p className="eyebrow">Painel de vendas</p>
          <h1>
            Usenanô <em>{destaque}</em>
          </h1>
        </div>
      </div>
      <Suspense fallback={<TabsFixas ativa={aba} />}>
        <Tabs ativa={aba} />
      </Suspense>
      <Suspense fallback={<div className="status-badge">Conectando…</div>}>
        <SyncBadge />
      </Suspense>
    </header>
  );
}

async function lerUltimaSync(): Promise<string | null | undefined> {
  try {
    return (await getSalesData()).ultimaSync;
  } catch {
    return undefined; // banco indisponível
  }
}

function horasDesde(iso: string) {
  return (Date.now() - new Date(iso).getTime()) / 36e5;
}

async function SyncBadge() {
  await io();
  const ultimaSync = await lerUltimaSync();
  if (ultimaSync === undefined) return null;
  if (ultimaSync === null) {
    return <div className="status-badge stale"><span /> Aguardando 1ª sincronização</div>;
  }
  const atrasado = horasDesde(ultimaSync) > 12;
  return (
    <div className={`status-badge${atrasado ? ' stale' : ''}`}>
      <span /> Sincronizado em {dataHoraBR(ultimaSync)}
    </div>
  );
}
