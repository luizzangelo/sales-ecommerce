import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';

/**
 * Abre a conversa da cliente no WhatsApp a partir de um pedido dela. O telefone
 * é lido só no clique, para não ir junto com a página nem aparecer no endereço
 * do painel. Fica atrás da mesma senha do painel (proxy.ts). Nada é enviado.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ pedido: string }> }) {
  const { pedido } = await params;
  if (!/^\d{1,9}$/.test(pedido)) return new NextResponse('Pedido inválido.', { status: 400 });

  const [r] = await sql<{ telefone: string }[]>`
    SELECT d.telefone_celular::text AS telefone
    FROM public.fato_vendas f
    JOIN public.dim_cliente d ON d.cpf = f.cpf_cliente
    WHERE f.pedido_numero = ${pedido}::bigint AND d.telefone_celular IS NOT NULL
    LIMIT 1
  `;
  const numero = r?.telefone.replace(/\D/g, '') ?? '';
  if (!/^\d{10,11}$/.test(numero)) {
    return new NextResponse('Esta cliente não tem um telefone válido no cadastro.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const resposta = NextResponse.redirect(`https://wa.me/55${numero}`, 302);
  resposta.headers.set('Cache-Control', 'no-store');
  resposta.headers.set('Referrer-Policy', 'no-referrer');
  return resposta;
}
