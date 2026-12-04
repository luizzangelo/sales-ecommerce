/** Lê números digitados do jeito brasileiro: "4,99", "1.234,50", "R$ 12", "12.5". */
export function lerNumero(texto: string): number | null {
  let s = String(texto ?? '').replace(/[^\d.,-]/g, '');
  if (!s || s === '-') return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const numeroBR = (v: number, casas = 2) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

/** Chave usada para casar o nome da peça entre pedidos, custos e links. */
export const chaveProduto = (nome: string) => nome.trim().toLowerCase().replace(/\s+/g, ' ');
