import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { dispararWorkflow } from '@/lib/github';

/**
 * Chamado a cada 30 minutos pelo pg_cron do Supabase (o agendamento do GitHub
 * atrasa ou pula execuções). Fica fora da senha do painel, então não aceita
 * nada e não devolve dados: só dispara a sincronização se nenhuma começou
 * nos últimos 20 minutos, o que limita o efeito de qualquer chamada avulsa.
 */
const INTERVALO_MIN = 20;

export async function POST() {
  const [ult] = await sql<{ recente: boolean }[]>`
    SELECT coalesce(max(inicio) > now() - make_interval(mins => ${INTERVALO_MIN}), false) AS recente
    FROM public.li_sync_log
  `;
  if (ult?.recente) return NextResponse.json({ disparado: false, motivo: 'sincronizou há pouco' });

  const r = await dispararWorkflow();
  return NextResponse.json({ disparado: r.ok }, { status: r.ok ? 202 : 502 });
}
