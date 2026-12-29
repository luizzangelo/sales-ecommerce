'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Info } from '@/components/Info';
import { BlocosClasses } from '@/components/BlocosClasses';
import { CLASSES, MUDANCA, type Classificacao } from '@/lib/rfm';

const DIA = 864e5;
const POR_PAGINA = 10;
/** Prazo mínimo e máximo, em dias, para esperar a próxima compra. */
const ESPERA_MIN = 15;
const ESPERA_MAX = 90;

const int = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const dec = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const brl0 = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (t: number) => new Date(t).toISOString().slice(0, 10).split('-').reverse().join('/');
const dias = (n: number) => `${int(n)} ${n === 1 ? 'dia' : 'dias'}`;
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const indiceDe = (nome: string) => CLASSES.findIndex((c) => c.nome === nome);
const EM_RISCO = indiceDe('Em risco');
const NAO_PODE_PERDER = indiceDe('Não pode perder');

type Situacao = 'Apenas 1 compra' | 'Aguardar recompra' | 'Entrar em contato';
type Cliente = {
  id: number;
  nome: string;
  busca: string;
  pedidos: number;
  total: number;
  primeira: number;
  ultima: number;
  parada: number;
  rfm: string;
  classe: number;
  mudanca: number;
  entre: number;
  /** Média de dias entre um pedido e o próximo; null para quem comprou uma vez só */
  intervalo: number | null;
  proxima: number | null;
  /** Dias depois da data esperada (negativo = ainda falta) */
  atraso: number | null;
  situacao: Situacao;
};

type Coluna = 'nome' | 'pedidos' | 'ultima' | 'total' | 'parada' | 'rfm' | 'classe' | 'primeira' | 'entre' | 'intervalo' | 'situacao' | 'proxima';
type Filtro = { tipo: 'classe'; indice: number } | { tipo: 'sumindo' | 'perdidas' | 'voltaram' };

const TITULO = { sumindo: 'Boas clientes sumindo', perdidas: 'Perdidas nos últimos 30 dias', voltaram: 'Voltaram nos últimos 30 dias' };

function passa(c: Cliente, f: Filtro | null) {
  if (!f) return true;
  if (f.tipo === 'classe') return c.classe === f.indice;
  if (f.tipo === 'sumindo') return c.classe === EM_RISCO || c.classe === NAO_PODE_PERDER;
  return c.mudanca === (f.tipo === 'perdidas' ? MUDANCA.perdida : MUDANCA.voltou);
}
const mesmo = (a: Filtro | null, b: Filtro) => a?.tipo === b.tipo && (a.tipo !== 'classe' || b.tipo !== 'classe' || a.indice === b.indice);

function comparar(a: Cliente, b: Cliente, col: Coluna, desc: boolean) {
  const [x, y] = col === 'classe' ? [CLASSES[a.classe].nome, CLASSES[b.classe].nome] : [a[col], b[col]];
  if (x == null || y == null) return Number(x == null) - Number(y == null); // sem valor fica sempre no fim
  const r = typeof x === 'string' ? x.localeCompare(String(y), 'pt-BR') : x - Number(y);
  return desc ? -r : r;
}

export function ClassificacaoClientes({ dados }: { dados: Classificacao }) {
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<{ col: Coluna; desc: boolean }>({ col: 'total', desc: true });
  const [pagina, setPagina] = useState(0);

  const clientes = useMemo(() => {
    const hoje = Date.parse(dados.hoje);
    return dados.clientes.map(([nome, pedidos, total, pri, ult, rfm, classe, mudanca, id]): Cliente => {
      const primeira = Date.parse(pri);
      const ultima = Date.parse(ult);
      const parada = Math.round((hoje - ultima) / DIA);
      const entre = Math.round((ultima - primeira) / DIA);
      const intervalo = pedidos > 1 ? Math.round(entre / (pedidos - 1)) : null;
      const espera = intervalo == null ? null : Math.min(ESPERA_MAX, Math.max(ESPERA_MIN, intervalo));
      return {
        id, nome, busca: normalizar(nome), pedidos, total, primeira, ultima, parada, rfm, classe, mudanca, entre, intervalo,
        proxima: espera == null ? null : ultima + espera * DIA,
        atraso: espera == null ? null : parada - espera,
        situacao: espera == null ? 'Apenas 1 compra' : parada > espera ? 'Entrar em contato' : 'Aguardar recompra',
      };
    });
  }, [dados]);

  const resumo = useMemo(() => {
    const r = CLASSES.map((_, indice) => ({ indice, clientes: 0, valor: 0 }));
    for (const c of clientes) {
      r[c.classe].clientes++;
      r[c.classe].valor += c.total;
    }
    return r;
  }, [clientes]);

  const visiveis = useMemo(() => {
    const termos = normalizar(busca).split(/\s+/).filter(Boolean);
    return clientes
      .filter((c) => passa(c, filtro) && termos.every((t) => c.busca.includes(t)))
      .sort((a, b) => comparar(a, b, ordem.col, ordem.desc));
  }, [clientes, filtro, busca, ordem]);

  if (!clientes.length) return null;

  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas - 1);
  const soma = (l: Cliente[]) => l.reduce((s, c) => s + c.total, 0);
  const grupo = (tipo: 'sumindo' | 'perdidas' | 'voltaram') => clientes.filter((c) => passa(c, { tipo }));
  const [sumindo, perdidas, voltaram] = [grupo('sumindo'), grupo('perdidas'), grupo('voltaram')];
  const umaVez = clientes.filter((c) => c.pedidos === 1).length / clientes.length;
  const classeAtiva = filtro?.tipo === 'classe' ? CLASSES[filtro.indice] : null;
  const nomeFiltro = !filtro ? 'Todas as clientes' : filtro.tipo === 'classe' ? CLASSES[filtro.indice].nome : TITULO[filtro.tipo];

  const escolher = (f: Filtro) => {
    setFiltro(mesmo(filtro, f) ? null : f);
    setPagina(0);
  };
  const limpar = () => {
    setFiltro(null);
    setBusca('');
    setPagina(0);
  };
  const ordenar = (col: Coluna) => {
    setOrdem((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: !['nome', 'classe', 'situacao'].includes(col) }));
    setPagina(0);
  };

  const th = (col: Coluna, titulo: string, opcoes: { num?: boolean; info?: ReactNode } = {}) => (
    <th className={opcoes.num ? 'num' : undefined} aria-sort={ordem.col === col ? (ordem.desc ? 'descending' : 'ascending') : undefined}>
      <span className="th-info">
        <button type="button" className="th-ordenar" onClick={() => ordenar(col)}>
          {titulo}
          {ordem.col === col && <span aria-hidden="true">{ordem.desc ? ' ↓' : ' ↑'}</span>}
        </button>
        {opcoes.info && (
          <Info id={`info-rfm-${col}`} rotulo={`O que é a coluna ${titulo}`} lado="fim">
            {opcoes.info}
          </Info>
        )}
      </span>
    </th>
  );

  return (
    <article className="card rfm">
      <div className="card-heading wrap">
        <div>
          <span className="metric-dot" style={{ ['--tint' as string]: 'var(--violet)' }} />
          <h3>Classificação das clientes</h3>
          <Info id="info-rfm" rotulo="Como a classificação é calculada">
            <b>Como a classificação é calculada</b>
            <span>Cada cliente recebe três notas de 1 a 5 (5 é sempre a melhor). Juntas, nesta ordem, elas formam o número da coluna RFM.</span>
            <ul>
              <li><b>R, há quantos dias comprou:</b> 5 até 15, 4 até 45, 3 até 90, 2 até 150, 1 mais de 150.</li>
              <li><b>F, quantos pedidos fez:</b> 5 com 7 ou mais, 4 com 5 ou 6, 3 com 3 ou 4, 2 com 2, 1 com 1.</li>
              <li>
                <b>M, quanto já gastou sem frete:</b> 5 a partir de {brl(dados.limitesValor[3])}, 4 de {brl(dados.limitesValor[2])}, 3 de{' '}
                {brl(dados.limitesValor[1])}, 2 de {brl(dados.limitesValor[0])}. Os limites se ajustam conforme a base muda.
              </li>
            </ul>
          </Info>
        </div>
        <p>todas as compras desde {data(Date.parse(dados.inicio)).slice(3)} · posição de hoje, não muda com o período</p>
      </div>

      <h4 className="rfm-titulo">Possíveis perdas <small>clique para ver quem são</small></h4>
      <div className="rfm-quadros">
        <button type="button" onClick={limpar}>
          <span>Clientes na base</span>
          <b>{int(clientes.length)}</b>
          <small>{int(umaVez * 100)}% compraram uma vez só</small>
        </button>
        <button type="button" aria-pressed={filtro?.tipo === 'sumindo'} onClick={() => escolher({ tipo: 'sumindo' })}>
          <span>{TITULO.sumindo}</span>
          <b className="bad-text">{int(sumindo.length)}</b>
          <small>Em risco + Não pode perder · gastaram {brl0(soma(sumindo))}</small>
        </button>
        <button type="button" aria-pressed={filtro?.tipo === 'perdidas'} onClick={() => escolher({ tipo: 'perdidas' })}>
          <span>{TITULO.perdidas}</span>
          <b className="warn-text">{int(perdidas.length)}</b>
          <small>passaram de 150 dias sem comprar · gastaram {brl0(soma(perdidas))}</small>
        </button>
        <button type="button" aria-pressed={filtro?.tipo === 'voltaram'} onClick={() => escolher({ tipo: 'voltaram' })}>
          <span>{TITULO.voltaram}</span>
          <b className="good-text">{int(voltaram.length)}</b>
          <small>estavam paradas e compraram de novo</small>
        </button>
      </div>

      <h4 className="rfm-titulo">Como está a base <small>clique numa classificação para filtrar a tabela</small></h4>
      <div className="rfm-classes">
        {CLASSES.map((c, i) => {
          const d = resumo[i].clientes - dados.antes[i];
          return (
            <button
              key={c.nome}
              type="button"
              aria-pressed={filtro?.tipo === 'classe' && filtro.indice === i}
              onClick={() => escolher({ tipo: 'classe', indice: i })}
            >
              <span><i style={{ background: c.cor }} />{c.nome}</span>
              <b>{int(resumo[i].clientes)} <em>{dec((resumo[i].clientes / clientes.length) * 100)}%</em></b>
              <small>{d ? `${d > 0 ? '+' : '−'}${int(Math.abs(d))} em 30 dias` : 'igual há 30 dias'} · {brl0(resumo[i].valor)}</small>
            </button>
          );
        })}
      </div>

      <h4 className="rfm-titulo">Tamanho de cada classificação</h4>
      <BlocosClasses
        resumo={resumo}
        ativa={filtro?.tipo === 'classe' ? filtro.indice : null}
        aoEscolher={(indice) => escolher({ tipo: 'classe', indice })}
      />

      <div className="rfm-barra">
        <label className="search-field">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.8 3.8" /></svg>
          <span className="sr-only">Buscar cliente pelo nome</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(0);
            }}
            placeholder="Buscar cliente…"
            autoComplete="off"
          />
          {busca && (
            <button type="button" className="search-clear" onClick={() => { setBusca(''); setPagina(0); }} aria-label="Limpar busca">×</button>
          )}
        </label>
        <p role="status">
          <b>{nomeFiltro}</b>: {int(visiveis.length)} · {brl0(soma(visiveis))} comprados
          {classeAtiva && <span> · {classeAtiva.oQueE}. O que fazer: {classeAtiva.fazer}.</span>}
        </p>
        {(filtro || busca) && <button type="button" className="rfm-limpar" onClick={limpar}>Limpar filtro</button>}
      </div>

      <div className="table-scroll rfm-rolagem">
        <table className="data-table rfm-tabela">
          <thead>
            <tr>
              {th('nome', 'Cliente')}
              {th('pedidos', 'Pedidos', { num: true })}
              {th('ultima', 'Última compra', { num: true })}
              {th('total', 'Total comprado', { num: true })}
              {th('parada', 'Dias sem comprar', { num: true })}
              {th('rfm', 'RFM', { num: true, info: <span>Três notas de 1 a 5, nesta ordem: <b>há quanto tempo comprou</b>, <b>quantos pedidos fez</b> e <b>quanto gastou</b>. 5 é sempre a melhor.</span> })}
              {th('classe', 'Classificação')}
              {th('primeira', 'Primeira compra', { num: true })}
              {th('entre', 'Dias entre 1ª e última', { num: true })}
              {th('intervalo', 'Compra a cada', { num: true, info: <span>Média de dias entre um pedido e o próximo. Só existe para quem comprou 2 vezes ou mais.</span> })}
              {th('situacao', 'Situação', {
                info: (
                  <>
                    <span><b>Aguardar recompra:</b> ainda está no ritmo dela.</span>
                    <span><b>Entrar em contato:</b> passou do prazo em que costuma voltar, ou de {ESPERA_MAX} dias.</span>
                  </>
                ),
              })}
              {th('proxima', 'Próxima compra esperada', { num: true, info: <span>Última compra mais o intervalo normal da cliente, sempre entre {ESPERA_MIN} e {ESPERA_MAX} dias.</span> })}
              <th>Contato</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.slice(atual * POR_PAGINA, (atual + 1) * POR_PAGINA).map((c) => (
              <tr key={c.id}>
                <td className="rfm-nome" title={c.nome}>{c.nome}</td>
                <td className="num">{int(c.pedidos)}</td>
                <td className="num">{data(c.ultima)}</td>
                <td className="num"><b>{brl(c.total)}</b></td>
                <td className="num">{int(c.parada)}</td>
                <td className="num"><b>{c.rfm}</b></td>
                <td><span className="pill rfm-pill" style={{ ['--c' as string]: CLASSES[c.classe].cor }}>{CLASSES[c.classe].nome}</span></td>
                <td className="num">{data(c.primeira)}</td>
                <td className="num">{int(c.entre)}</td>
                <td className="num">{c.intervalo == null ? '—' : c.intervalo < 1 ? 'mesmo dia' : dias(c.intervalo)}</td>
                <td className={c.situacao === 'Entrar em contato' ? 'warn-text' : c.situacao === 'Aguardar recompra' ? 'good-text' : 'faint'}>{c.situacao}</td>
                <td className="num">
                  {c.proxima == null || c.atraso == null ? '—' : (
                    <>
                      {data(c.proxima)}
                      <small className={c.atraso > 0 ? 'warn-text' : 'faint'}>
                        {c.atraso > 0 ? `${dias(c.atraso)} de atraso` : c.atraso === 0 ? 'hoje' : `em ${dias(-c.atraso)}`}
                      </small>
                    </>
                  )}
                </td>
                <td>
                  <a className="rfm-whats" href={`/api/whatsapp/${c.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Abrir conversa com ${c.nome} no WhatsApp (nova aba)`}>
                    WhatsApp
                  </a>
                </td>
              </tr>
            ))}
            {!visiveis.length && (
              <tr><td colSpan={13} className="empty-row">Nenhuma cliente encontrada.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="rfm-paginas">
        <span>{visiveis.length ? `${int(atual * POR_PAGINA + 1)} a ${int(Math.min(visiveis.length, (atual + 1) * POR_PAGINA))} de ${int(visiveis.length)}` : ''}</span>
        <div>
          <button type="button" disabled={atual === 0} onClick={() => setPagina(atual - 1)}>Anterior</button>
          <button type="button" disabled={atual >= paginas - 1} onClick={() => setPagina(atual + 1)}>Próxima</button>
        </div>
      </div>
      <p className="caption rfm-nota">
        Total comprado não inclui o frete. O cadastro genérico “CLIENTE WPP”, que junta vendas de várias pessoas, fica fora. O botão do WhatsApp só abre a conversa: nada é enviado.
      </p>
    </article>
  );
}
