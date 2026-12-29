/**
 * Classificação das clientes pela matriz RFM: nomes, cores e textos.
 * O cálculo fica em classificacao.ts; aqui só o que a tela também usa.
 */
export const CLASSES = [
  { nome: 'Campeões', cor: '#4fd38f', oQueE: '7 ou mais pedidos, comprou há pouco', fazer: 'agradecer e mostrar as novidades antes' },
  { nome: 'Cliente fiel', cor: '#7f9bff', oQueE: '5 ou mais pedidos, segue comprando', fazer: 'manter o contato e oferecer combinações' },
  { nome: 'Fiéis em potencial', cor: '#a68cf5', oQueE: '2 a 4 pedidos, comprou há até 45 dias', fazer: 'incentivar o próximo pedido' },
  { nome: 'Novos clientes', cor: '#c9d3ea', oQueE: '1º pedido há até 15 dias', fazer: 'acompanhar a entrega e convidar para a 2ª compra' },
  { nome: 'Cliente promissor', cor: '#7cc7f2', oQueE: '1 pedido, entre 16 e 45 dias atrás', fazer: 'chamar para a 2ª compra agora' },
  { nome: 'Precisa de atenção', cor: '#f0d067', oQueE: '46 a 90 dias sem comprar, gastou bem ou fez 3 a 4 pedidos', fazer: 'chamar com novidade do estilo dela' },
  { nome: 'Prestes a dormir', cor: '#c7b48a', oQueE: '1 ou 2 pedidos, 46 a 90 dias sem comprar, gastou menos', fazer: 'lembrar da loja com uma oferta simples' },
  { nome: 'Hibernando', cor: '#a9b0c0', oQueE: '1 ou 2 pedidos, mais de 90 dias sem comprar', fazer: 'oferta de volta, sem gastar muito tempo' },
  { nome: 'Em risco', cor: '#ffa45c', oQueE: 'mais de 90 dias sem comprar, comprava bem', fazer: 'chamar uma a uma no WhatsApp' },
  { nome: 'Não pode perder', cor: '#ff6f91', oQueE: '7 ou mais pedidos e parou há mais de 90 dias', fazer: 'contato pessoal, prioridade máxima' },
  { nome: 'Perdido', cor: '#e58f86', oQueE: '1 pedido só, há mais de 150 dias', fazer: 'campanha geral de vez em quando' },
] as const;

export type NomeClasse = (typeof CLASSES)[number]['nome'];

/** O que mudou para a cliente nos últimos 30 dias. */
export const MUDANCA = { nenhuma: 0, perdida: 1, voltou: 2 } as const;

/** Uma cliente em forma de lista, para a página não repetir o nome de cada campo 2 mil vezes. */
export type ClienteRfm = [
  nome: string,
  pedidos: number,
  total: number,
  /** 'YYYY-MM-DD' */
  primeira: string,
  ultima: string,
  /** Três dígitos: recência, frequência e valor */
  rfm: string,
  /** Posição em CLASSES */
  classe: number,
  mudanca: number,
  /** Número do último pedido, usado para achar o telefone no clique do WhatsApp */
  ultimoPedido: number,
];

export type Classificacao = {
  hoje: string;
  inicio: string;
  clientes: ClienteRfm[];
  /** Quantas clientes cada classe tinha 30 dias atrás, na ordem de CLASSES */
  antes: number[];
  /** Valores a partir dos quais a nota de valor passa a 2, 3, 4 e 5 */
  limitesValor: number[];
};
