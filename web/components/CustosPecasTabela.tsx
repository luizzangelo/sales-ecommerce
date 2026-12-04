'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { salvarCustosPecas } from '@/app/financeiro/actions';
import type { Situacao } from '@/lib/financeiro';
import { chaveProduto, lerNumero, numeroBR } from '@/lib/numero';

export type LinhaCusto = {
  chave: string;
  nome: string;
  pecas: number;
  preco: number;
  custoSistema: number;
  minC: number;
  maxC: number;
  markup: number | null;
  real: number | null;
  base: number;
  situacao: Situacao;
  revisar: boolean;
  flags: { semCusto: boolean; suspeita: boolean; baixa: boolean; mudou: boolean };
  url: string;
  linkDireto: boolean;
};

type Filtro = 'todas' | 'revisar' | 'sem' | 'mudou' | 'baixa' | 'corrigidos';

const SITUACAO: Record<Situacao, { rotulo: string; classe: string }> = {
  corrigido: { rotulo: 'Corrigido', classe: 'ok' },
  'sem-custo': { rotulo: 'Sem custo', classe: 'bad' },
  suspeita: { rotulo: 'Suspeita', classe: 'warn' },
  'margem-baixa': { rotulo: 'Margem baixa', classe: 'warn' },
  'custo-mudou': { rotulo: 'Custo mudou', classe: 'info' },
  ok: { rotulo: 'OK', classe: 'ok' },
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const int = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });

/** Lê "produto;custo" ou "produto,custo" (com ou sem cabeçalho). */
function lerCsv(texto: string) {
  const out: { nome: string; custo: number }[] = [];
  for (const bruta of texto.split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const sep = linha.includes(';') ? ';' : linha.includes('\t') ? '\t' : ',';
    const partes = linha.split(sep).map((p) => p.trim().replace(/^"(.*)"$/, '$1'));
    if (partes.length < 2) continue;
    // Com vírgula como separador, "Blusa,34,45" vira 3 partes: junta o fim como número
    const custoTxt = sep === ',' && partes.length > 2 ? partes.slice(-2).join(',') : partes[partes.length - 1];
    const nome = sep === ',' && partes.length > 2 ? partes.slice(0, -2).join(',') : partes.slice(0, -1).join(sep);
    const custo = lerNumero(custoTxt);
    if (custo === null || custo <= 0) continue;
    out.push({ nome, custo });
  }
  return out;
}

export function CustosPecasTabela({
  linhas,
  contagens,
}: {
  linhas: LinhaCusto[];
  contagens: { todas: number; revisar: number; semCusto: number; mudou: number; baixa: number; corrigidos: number };
}) {
  const [filtro, setFiltro] = useState<Filtro>(contagens.revisar ? 'revisar' : 'todas');
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries(linhas.map((l) => [l.chave, l.real != null ? numeroBR(l.real) : ''])),
  );
  const [msg, setMsg] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [salvando, start] = useTransition();
  const arquivo = useRef<HTMLInputElement>(null);

  const visiveis = useMemo(
    () =>
      linhas.filter((l) =>
        filtro === 'todas' ? true
          : filtro === 'revisar' ? l.revisar
          : filtro === 'sem' ? l.flags.semCusto && l.real == null
          : filtro === 'mudou' ? l.flags.mudou
          : filtro === 'baixa' ? l.flags.baixa
          : l.real != null,
      ),
    [linhas, filtro],
  );

  const alterados = linhas.filter((l) => {
    const t = (textos[l.chave] ?? '').trim();
    const v = t ? lerNumero(t) : null;
    return v !== l.real;
  });

  const filtros: { id: Filtro; rotulo: string; n: number }[] = [
    { id: 'todas', rotulo: 'Todas', n: contagens.todas },
    { id: 'revisar', rotulo: 'Para revisar', n: contagens.revisar },
    { id: 'sem', rotulo: 'Sem custo', n: contagens.semCusto },
    { id: 'mudou', rotulo: 'Custo mudou', n: contagens.mudou },
    { id: 'baixa', rotulo: 'Margem baixa', n: contagens.baixa },
    { id: 'corrigidos', rotulo: 'Corrigidos', n: contagens.corrigidos },
  ];

  function salvar() {
    const lista: { nome: string; custo: number | null }[] = [];
    for (const l of alterados) {
      const t = (textos[l.chave] ?? '').trim();
      const v = t ? lerNumero(t) : null;
      if (t && (v === null || v <= 0)) {
        setMsg({ texto: `Custo inválido em "${l.nome}".`, erro: true });
        return;
      }
      lista.push({ nome: l.nome, custo: v });
    }
    start(async () => {
      const r = await salvarCustosPecas(lista);
      setMsg({ texto: r.mensagem, erro: !r.ok });
    });
  }

  async function importar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const lidos = lerCsv(await f.text());
    const porChave = new Map(linhas.map((l) => [l.chave, l]));
    const novos = { ...textos };
    let achados = 0;
    const faltando: string[] = [];
    for (const r of lidos) {
      const l = porChave.get(chaveProduto(r.nome));
      if (!l) {
        faltando.push(r.nome);
        continue;
      }
      novos[l.chave] = numeroBR(r.custo);
      achados += 1;
    }
    setTextos(novos);
    setFiltro('todas');
    setMsg({
      texto: achados
        ? `${achados} custos preenchidos pela planilha. Confira e clique em Salvar custos.` +
          (faltando.length ? ` ${faltando.length} peças da planilha não foram vendidas nos últimos 12 meses.` : '')
        : 'Nenhuma peça da planilha foi encontrada. Use uma coluna com o nome da peça e outra com o custo.',
      erro: !achados,
    });
  }

  return (
    <>
      <article className="card">
        <div className="card-heading wrap">
          <div>
            <span className="metric-dot" style={{ ['--tint' as string]: 'var(--violet)' }} />
            <h3>Revisar custos · em ordem de faturamento</h3>
          </div>
          <div className="segmented" role="group" aria-label="Filtrar peças">
            {filtros.map((f) => (
              <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>
                {f.rotulo}
                {f.id !== 'todas' && ` · ${f.n}`}
              </button>
            ))}
          </div>
        </div>
        <div className="table-scroll">
          <table className="data-table cost-table">
            <thead>
              <tr>
                <th>Peça</th>
                <th>Site</th>
                <th className="num">Peças 12m</th>
                <th className="num">Preço</th>
                <th className="num">Custo no sistema</th>
                <th className="num">Markup</th>
                <th>Situação</th>
                <th className="num">Custo real</th>
                <th className="num">Margem</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((l) => {
                const t = (textos[l.chave] ?? '').trim();
                const digitado = t ? lerNumero(t) : null;
                const usado = digitado && digitado > 0 ? digitado : l.base;
                const margem = l.preco ? ((l.preco - usado) / l.preco) * 100 : null;
                const sit = digitado && digitado > 0 ? SITUACAO.corrigido : SITUACAO[l.situacao === 'corrigido' ? 'ok' : l.situacao];
                const variou = l.flags.mudou ? `variou ${brl(l.minC)}–${brl(l.maxC)}` : null;
                return (
                  <tr key={l.chave}>
                    <td className="product-cell">{l.nome}</td>
                    <td>
                      <a
                        className="site-link"
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={l.linkDireto ? l.url : 'Peça fora do ar: abre a busca do site'}
                      >
                        {l.linkDireto ? 'Ver no site' : 'Buscar'}
                        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H4v12h12v-4M11 4h5v5M16 4l-7 7" /></svg>
                        <span className="sr-only"> (abre em nova aba)</span>
                      </a>
                    </td>
                    <td className="num">{int(l.pecas)}</td>
                    <td className="num">{brl(l.preco)}</td>
                    <td className="num">
                      {l.flags.semCusto ? brl(0) : brl(l.custoSistema)}
                      {variou && <span className="sub">{variou}</span>}
                    </td>
                    <td className="num"><b>{l.markup ? `${numeroBR(l.markup)}×` : '—'}</b></td>
                    <td><span className={`pill ${sit.classe}`}>{sit.rotulo}</span></td>
                    <td className="num">
                      <span className="goal-field cost-input">
                        <span>R$</span>
                        <input
                          aria-label={`Custo real de ${l.nome}`}
                          inputMode="decimal"
                          placeholder="usar sistema"
                          value={textos[l.chave] ?? ''}
                          onChange={(e) => {
                            setTextos({ ...textos, [l.chave]: e.target.value });
                            setMsg(null);
                          }}
                        />
                      </span>
                    </td>
                    <td className="num">
                      <b className={margem != null && margem < 35 ? 'warn-text' : undefined}>
                        {margem == null ? '—' : `${numeroBR(margem, 1)}%`}
                        {l.flags.semCusto && !digitado && '*'}
                      </b>
                    </td>
                  </tr>
                );
              })}
              {!visiveis.length && (
                <tr>
                  <td colSpan={9} className="empty-row">Nenhuma peça neste filtro.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
      <div className="table-actions">
        <span className="caption">
          {alterados.length
            ? `${alterados.length} ${alterados.length === 1 ? 'custo alterado' : 'custos alterados'} · ainda não salvos`
            : `${contagens.corrigidos} ${contagens.corrigidos === 1 ? 'custo corrigido' : 'custos corrigidos'} · * sem custo no sistema: usa preço ÷ 2`}
        </span>
        <div className="hero-actions">
          <input ref={arquivo} type="file" accept=".csv,.txt,text/csv" hidden onChange={importar} />
          <button type="button" className="secondary-btn" onClick={() => arquivo.current?.click()}>
            Importar planilha de custos (CSV)
          </button>
          <button type="button" className="primary-btn" onClick={salvar} disabled={salvando || !alterados.length}>
            {salvando ? 'Salvando…' : 'Salvar custos'}
          </button>
        </div>
      </div>
      {msg && (
        <p className={`goal-msg${msg.erro ? ' error' : ''}`} role="status" style={{ textAlign: 'right' }}>
          {msg.texto}
        </p>
      )}
    </>
  );
}
