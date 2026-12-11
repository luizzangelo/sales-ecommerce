'use server';

import { updateTag } from 'next/cache';
import { sql } from '@/lib/db';
import { dispararWorkflow } from '@/lib/github';

export type SyncStatus = { status: string; inicio: string; fim: string | null } | null;

/** Dispara o workflow do GitHub que busca os dados novos na Loja Integrada. */
export async function dispararAtualizacao(): Promise<{ ok: boolean; mensagem: string; desde: string }> {
  const desde = new Date().toISOString();
  if (!process.env.GITHUB_TOKEN) {
    updateTag('vendas');
    return {
      ok: false,
      mensagem: 'Painel recarregado. A busca na loja roda sozinha a cada 30 minutos.',
      desde,
    };
  }

  const res = await dispararWorkflow();
  if (!res.ok) {
    return { ok: false, mensagem: `Não foi possível iniciar a atualização (GitHub ${res.status}).`, desde };
  }
  return { ok: true, mensagem: 'Buscando pedidos novos na Loja Integrada…', desde };
}

/** Última execução do pipeline (para acompanhar a atualização em andamento). */
export async function statusAtualizacao(desde: string): Promise<SyncStatus> {
  const [row] = await sql<{ status: string; inicio: Date; fim: Date | null }[]>`
    SELECT status, inicio, fim FROM public.li_sync_log
    WHERE inicio >= ${desde}::timestamptz - interval '1 minute'
    ORDER BY inicio DESC LIMIT 1
  `;
  if (!row) return null;
  return {
    status: row.status,
    inicio: new Date(row.inicio).toISOString(),
    fim: row.fim ? new Date(row.fim).toISOString() : null,
  };
}

export async function recarregarPainel() {
  updateTag('vendas');
}

/** Grava (ou troca) a meta de faturamento de um mês. */
export async function salvarMeta(mes: string, valor: number): Promise<{ ok: boolean; mensagem: string }> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return { ok: false, mensagem: 'Mês inválido.' };
  if (!Number.isFinite(valor) || valor <= 0 || valor > 100_000_000) {
    return { ok: false, mensagem: 'Digite um valor maior que zero.' };
  }
  const centavos = Math.round(valor * 100) / 100;
  try {
    await sql`
      INSERT INTO public.metas_mensais (mes, valor) VALUES (${mes}, ${centavos})
      ON CONFLICT (mes) DO UPDATE SET valor = excluded.valor, atualizado_em = now()
    `;
  } catch (e) {
    console.error(e);
    return { ok: false, mensagem: 'Não foi possível salvar a meta. Tente de novo.' };
  }
  updateTag('metas');
  return { ok: true, mensagem: 'Meta salva.' };
}
