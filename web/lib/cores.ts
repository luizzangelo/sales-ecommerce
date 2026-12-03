/**
 * Cores fixas por nome nos gráficos de rosca, para que "Formas de pagamento"
 * e "Tipo de envio" não fiquem com as mesmas cores.
 */

const PAGAMENTO: Record<string, string> = {
  'Mercado Pago': '#009ee3', // azul do Mercado Pago
  Pix: '#32bcad', // verde-água do Pix
  'Pagamento na entrega': '#f2a93b',
};
const PAGAMENTO_EXTRA = ['#1f6feb', '#7a8bd8', '#5bb5e8', '#9aa3b5'];

const ENVIO: [RegExp, string][] = [
  [/motoboy/i, '#f26b3a'],
  [/retira/i, '#8b68df'],
  [/super\s*frete/i, '#d6589b'],
  [/\bpac\b|sedex|correios/i, '#e9b400'],
  [/frete fixo/i, '#c08457'],
];
const ENVIO_EXTRA = ['#e0855a', '#b48be8', '#e98fb8', '#9aa3b5'];

const OUTROS = '#b4b9c4';

function mapa(nomes: string[], corDe: (nome: string) => string | undefined, extras: string[]) {
  let i = 0;
  return Object.fromEntries(
    nomes.map((nome) => [nome, nome === 'Outros' ? OUTROS : corDe(nome) ?? extras[i++ % extras.length]]),
  );
}

export function coresPagamento(nomes: string[]) {
  return mapa(nomes, (n) => PAGAMENTO[n], PAGAMENTO_EXTRA);
}

export function coresEnvio(nomes: string[]) {
  return mapa(nomes, (n) => ENVIO.find(([re]) => re.test(n))?.[1], ENVIO_EXTRA);
}
