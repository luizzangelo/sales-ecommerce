import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { dispararWorkflow } from '@/lib/github';

/**
 * Chamado a cada 30 minutos pelo pg_cron do Supabase (o agendamento do GitHub
 * atrasa ou pula execuções). Fica fora da senha do painel, então não aceita
 * nada e não devolve dados: só dispara se nenhuma sincronização começou e
 * nenhum disparo foi feito nos últimos 20 minutos, o que limita o efeito de
 * qualquer chamada avulsa. O disparo é anotado na hora, porque a execução só
 * aparece em li_sync_log quando o GitHub a inicia, cerca de 1 minuto depois.
 */
const INTERVALO_MIN = 20;

export async function POST() {
  const reservado = await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(8301)`;
    const [r] = await tx<{ id: number }[]>`
      INSERT INTO public.painel_disparo (disparado)
      SELECT NULL
      WHERE NOT EXISTS (
        SELECT 1 FROM public.painel_disparo
        WHERE em > now() - make_interval(mins => ${INTERVALO_MIN}) AND disparado IS NOT FALSE
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.li_sync_log WHERE inicio > now() - make_interval(mins => ${INTERVALO_MIN})
      )
      RETURNING id
    `;
    return r?.id ?? null;
  });
  if (reservado == null) return NextResponse.json({ disparado: false, motivo: 'sincronizou há pouco' });

  const r = await dispararWorkflow();
  await sql`UPDATE public.painel_disparo SET disparado = ${r.ok} WHERE id = ${reservado}`;
  return NextResponse.json({ disparado: r.ok }, { status: r.ok ? 202 : 502 });
}
