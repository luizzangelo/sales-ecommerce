'use server';

import { updateTag } from 'next/cache';
import { sql } from '@/lib/db';
import { PREMISSAS_PADRAO, type Premissas } from '@/lib/financeiro-data';
import { chaveProduto } from '@/lib/numero';

type Resultado = { ok: boolean; mensagem: string };

const NUMERICAS = [
  'cartao', 'pix', 'li', 'embalagem', 'motoboy', 'freteGratis', 'lucroDesejado', 'impostoMeta',
  'aliquotaSimples', 'ajusteCusto', 'markupSuspeito', 'divisorSemCusto',
] as const;

/** Grava as premissas que mudaram (taxas, embalagem, lucro desejado, ajuste de custo…). */
export async function salvarPremissas(parcial: Partial<Premissas>): Promise<Resultado> {
  const limpo: Partial<Premissas> = {};
  for (const k of NUMERICAS) {
    if (parcial[k] === undefined) continue;
    const v = Number(parcial[k]);
    if (!Number.isFinite(v) || v < -100 || v > 100000) return { ok: false, mensagem: 'Confira os números digitados.' };
    if (k === 'impostoMeta' && (v < 0 || v > 100)) return { ok: false, mensagem: 'O imposto da Meta deve ficar entre 0% e 100%.' };
    limpo[k] = Math.round(v * 10000) / 10000;
  }
  if (parcial.regime) limpo.regime = parcial.regime === 'simples' ? 'simples' : 'mei';
  if (limpo.divisorSemCusto !== undefined && limpo.divisorSemCusto <= 0) limpo.divisorSemCusto = PREMISSAS_PADRAO.divisorSemCusto;
  try {
    await sql`
      INSERT INTO public.fin_config (id, dados) VALUES (1, ${sql.json(limpo)})
      ON CONFLICT (id) DO UPDATE SET dados = fin_config.dados || excluded.dados, atualizado_em = now()
    `;
  } catch (e) {
    console.error(e);
    return { ok: false, mensagem: 'Não foi possível salvar. Tente de novo.' };
  }
  updateTag('financeiro');
  return { ok: true, mensagem: 'Premissas salvas.' };
}

/** Troca a lista inteira de custos fixos do mês. */
export async function salvarCustosFixos(lista: { nome: string; valor: number }[]): Promise<Resultado> {
  const limpa = lista
    .map((f) => ({ nome: String(f.nome ?? '').trim().slice(0, 80), valor: Number(f.valor) }))
    .filter((f) => f.nome);
  if (limpa.some((f) => !Number.isFinite(f.valor) || f.valor < 0 || f.valor > 10_000_000)) {
    return { ok: false, mensagem: 'Confira os valores digitados.' };
  }
  try {
    await sql.begin(async (tx) => {
      await tx`DELETE FROM public.fin_custo_fixo`;
      for (const [i, f] of limpa.entries()) {
        await tx`INSERT INTO public.fin_custo_fixo (nome, valor, ordem) VALUES (${f.nome}, ${f.valor}, ${i + 1})`;
      }
    });
  } catch (e) {
    console.error(e);
    return { ok: false, mensagem: 'Não foi possível salvar. Tente de novo.' };
  }
  updateTag('financeiro');
  return { ok: true, mensagem: 'Custos fixos salvos.' };
}

/** Grava o custo real das peças; custo null apaga a correção e volta ao do sistema. */
export async function salvarCustosPecas(lista: { nome: string; custo: number | null }[]): Promise<Resultado> {
  if (!lista.length) return { ok: true, mensagem: 'Nada para salvar.' };
  if (lista.length > 2000) return { ok: false, mensagem: 'Lista grande demais.' };
  for (const c of lista) {
    if (c.custo !== null && (!Number.isFinite(c.custo) || c.custo < 0 || c.custo > 100000)) {
      return { ok: false, mensagem: `Custo inválido para "${c.nome}".` };
    }
  }
  try {
    await sql.begin(async (tx) => {
      for (const c of lista) {
        const nome = String(c.nome).trim().slice(0, 200);
        const chave = chaveProduto(nome);
        if (!chave) continue;
        if (c.custo === null) {
          await tx`DELETE FROM public.fin_custo_peca WHERE produto = ${chave}`;
        } else {
          await tx`
            INSERT INTO public.fin_custo_peca (produto, nome, custo) VALUES (${chave}, ${nome}, ${c.custo})
            ON CONFLICT (produto) DO UPDATE SET custo = excluded.custo, nome = excluded.nome, atualizado_em = now()
          `;
        }
      }
    });
  } catch (e) {
    console.error(e);
    return { ok: false, mensagem: 'Não foi possível salvar. Tente de novo.' };
  }
  updateTag('financeiro');
  const n = lista.length;
  return { ok: true, mensagem: `${n} ${n === 1 ? 'custo salvo' : 'custos salvos'}. As contas já usam o valor novo.` };
}
