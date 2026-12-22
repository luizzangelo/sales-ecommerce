'use client';

import { useMemo, useState } from 'react';
import { Info } from '@/components/Info';
import type { Estoque, SituacaoEstoque } from '@/lib/financeiro';

type Filtro = 'todas' | SituacaoEstoque;

const SITUACAO: Record<SituacaoEstoque, { rotulo: string; classe: string }> = {
  esgotada: { rotulo: 'Esgotada', classe: 'bad' },
  acabando: { rotulo: 'Acabando', classe: 'warn' },
  ok: { rotulo: 'Ok', classe: 'ok' },
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const int = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const dec = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Minúsculas e sem acento, para a busca achar "macacao" em "Macacão". */
const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const foto = (caminho: string, tamanho: string) => `https://cdn.awsli.com.br/${tamanho}/${caminho}`;

export function EstoqueTabela({ estoque }: { estoque: Estoque }) {
  const { linhas, contagens, unidades, valor, unidadesSemPreco, diasRitmo: DIAS_RITMO } = estoque;
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busca, setBusca] = useState('');
  const buscando = busca.trim().length > 0;
  const visiveis = useMemo(() => {
    const termos = normalizar(busca).split(/\s+/).filter(Boolean);
    return linhas.filter((l) => {
      if (filtro !== 'todas' && l.situacao !== filtro) return false;
      const nome = normalizar(l.nome);
      return termos.every((t) => nome.includes(t));
    });
  }, [linhas, filtro, busca]);

  // Exemplo da conta com uma peça real, para a explicação da coluna "Dura"
  const exemplo = linhas.find((l) => l.dias != null);

  const filtros: { id: Filtro; rotulo: string; n: number }[] = [
    { id: 'todas', rotulo: 'Todas', n: contagens.todas },
    { id: 'esgotada', rotulo: 'Esgotadas', n: contagens.esgotada },
    { id: 'acabando', rotulo: 'Acabando', n: contagens.acabando },
    { id: 'ok', rotulo: 'Ok', n: contagens.ok },
  ];

  return (
    <article className="card">
      <div className="card-heading wrap">
        <div>
          <span className="metric-dot" style={{ ['--tint' as string]: 'var(--mint)' }} />
          <h3>Estoque das peças ativas · em ordem de faturamento</h3>
        </div>
        <div className="segmented" role="group" aria-label="Filtrar peças por estoque">
          {filtros.map((f) => (
            <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>
              {f.rotulo}
              {f.id !== 'todas' && ` · ${f.n}`}
            </button>
          ))}
        </div>
      </div>

      <div className="stock-facts">
        <div><span>Peças ativas no site</span><b>{int(contagens.todas)}</b></div>
        <div><span>Unidades disponíveis</span><b className="good-text">{int(unidades)}</b></div>
        <div><span>Esgotadas</span><b className="bad-text">{int(contagens.esgotada)}</b></div>
        <div><span>Acabando</span><b className="warn-text">{int(contagens.acabando)}</b></div>
        <div><span>Total em estoque</span><b>{brl(valor)}</b></div>
      </div>

      <div className="stock-search">
        <label className="search-field">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.8 3.8" /></svg>
          <span className="sr-only">Buscar peça pelo nome</span>
          <input
            type="search"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              if (filtro !== 'todas') setFiltro('todas');
            }}
            placeholder="Buscar peça pelo nome…"
            autoComplete="off"
          />
          {busca && (
            <button type="button" className="search-clear" onClick={() => setBusca('')} aria-label="Limpar busca">
              ×
            </button>
          )}
        </label>
        {buscando && (
          <span className="caption" role="status">
            {visiveis.length === 1 ? '1 peça encontrada' : `${int(visiveis.length)} peças encontradas`}
          </span>
        )}
      </div>

      <div className="table-scroll">
        <table className="data-table stock-table">
          <thead>
            <tr>
              <th>Foto</th>
              <th>Peça e cores/tamanhos</th>
              <th className="num">Faturamento 12m</th>
              <th className="num">Vendidas {DIAS_RITMO}d</th>
              <th className="num">Em estoque</th>
              <th className="num">
                <span className="th-info">
                  Dura
                  <Info id="info-dura" rotulo="O que é a coluna Dura" lado="fim">
                    <b>Quantos dias o estoque aguenta?</b>
                    <span>
                      Estima quantos dias o estoque da peça aguenta no ritmo de vendas dos últimos {DIAS_RITMO} dias:
                      unidades em estoque ÷ peças vendidas por dia nesse período.
                    </span>
                    {exemplo && (
                      <span>
                        Ex.: {exemplo.nome} tem {int(exemplo.estoque)} em estoque e vendeu {int(exemplo.vendidas90)} em{' '}
                        {DIAS_RITMO} dias ({dec(exemplo.vendidas90 / DIAS_RITMO)} por dia), então dura cerca de {int(exemplo.dias ?? 0)} dias.
                      </span>
                    )}
                    <ul>
                      <li><b>Sem venda recente:</b> a peça não vendeu nos últimos {DIAS_RITMO} dias, então não dá para estimar.</li>
                      <li><b>Acabando:</b> dura menos de 30 dias ou tem até 2 unidades.</li>
                      <li>É uma estimativa: promoções e anúncios mudam o ritmo.</li>
                    </ul>
                  </Info>
                </span>
              </th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l) => {
              const sit = SITUACAO[l.situacao];
              const comEstoque = l.variacoes.filter((v) => v.disponivel > 0).length;
              const comNome = l.variacoes.filter((v) => v.nome);
              return (
                <tr key={l.id}>
                  <td className="thumb-cell">
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="stock-thumb" tabIndex={-1} aria-hidden="true">
                      {l.imagem ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={foto(l.imagem, '210x210')}
                          srcSet={`${foto(l.imagem, '210x210')} 1x, ${foto(l.imagem, '380x380')} 2x`}
                          alt=""
                          width={72}
                          height={90}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span>sem foto</span>
                      )}
                    </a>
                  </td>
                  <td className="stock-product">
                    <div>
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="stock-name">
                        {l.nome}
                        <span className="sr-only"> (abre no site em nova aba)</span>
                      </a>
                      {comNome.length > 0 && (
                        <span className="sub"> · {comEstoque} de {l.variacoes.length} com estoque</span>
                      )}
                    </div>
                    {comNome.length > 0 && (
                      <div className="stock-chips">
                        {comNome.map((v, i) => (
                          <span key={i} className={`stock-chip${v.disponivel > 0 ? '' : ' zero'}`}>
                            {v.nome}
                            {v.disponivel > 0 ? <b>{int(v.disponivel)}</b> : <span className="sr-only"> esgotado</span>}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="num">{l.receita ? brl(l.receita) : <span className="faint">—</span>}</td>
                  <td className="num">{int(l.vendidas90)}</td>
                  <td className={`num stock-qty${l.estoque ? '' : ' bad-text'}`}>{int(l.estoque)}</td>
                  <td className="num faint">
                    {l.estoque === 0 ? '—' : l.dias != null ? `~${int(l.dias)} dias` : 'sem venda recente'}
                  </td>
                  <td><span className={`pill ${sit.classe}`}>{sit.rotulo}</span></td>
                </tr>
              );
            })}
            {!visiveis.length && (
              <tr>
                <td colSpan={7} className="empty-row">
                  {buscando ? `Nenhuma peça ativa com "${busca.trim()}" no nome.` : 'Nenhuma peça neste filtro.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="caption stock-caption">
        Só peças e cores/tamanhos ativos no site. O estoque é lido da Loja Integrada a cada sincronização (a cada 30 minutos).
        Cores/tamanhos riscados estão esgotados. Total em estoque é quanto a loja fatura se vender todas as unidades
        disponíveis pelo preço atual do site: o promocional, quando há, ou o cheio.
        {unidadesSemPreco > 0 && ` ${int(unidadesSemPreco)} unidades sem preço na loja ficaram fora do total.`}
      </p>
    </article>
  );
}
