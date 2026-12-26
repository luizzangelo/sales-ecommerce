/** Mês em que a Meta passou a repassar PIS/Cofins e ISS aos anunciantes do Brasil. */
const INICIO_REPASSE = '2026-01';

/**
 * PIS/Cofins (9,25%) + ISS (2,9%) = 12,15% cobrados por dentro: gasto ÷ (1 − 0,1215),
 * ou seja, 13,83% sobre o gasto que a Meta informa (sem imposto).
 */
export const IMPOSTO_META_PADRAO = 13.83;

/** Gasto com imposto. `data` é o mês ('YYYY-MM') ou o dia ('YYYY-MM-DD') do gasto. */
export const comImpostoMeta = (gasto: number, data: string, pct: number) =>
  data.slice(0, 7) >= INICIO_REPASSE ? gasto * (1 + pct / 100) : gasto;
