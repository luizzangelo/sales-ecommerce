'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CLASSES } from '@/lib/rfm';

type Medida = 'clientes' | 'valor';
export type ResumoClasse = { indice: number; clientes: number; valor: number };
type Bloco = { indice: number; x: number; y: number; w: number; h: number };

const int = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const parte = (v: number, total: number) => {
  const p = total ? (v / total) * 100 : 0;
  return `${p.toLocaleString('pt-BR', { maximumFractionDigits: p < 1 ? 1 : 0 })}%`;
};

/** Divide o retângulo em blocos com área proporcional ao valor, o mais quadrados possível (treemap). */
function distribuir(itens: { indice: number; v: number }[], W: number, H: number): Bloco[] {
  const soma = itens.reduce((s, i) => s + i.v, 0);
  let resto = itens.filter((i) => i.v > 0).sort((a, b) => b.v - a.v).map((i) => ({ indice: i.indice, area: (i.v / soma) * W * H }));
  const pior = (fila: { area: number }[], lado: number) => {
    const a = fila.reduce((s, i) => s + i.area, 0);
    return Math.max(...fila.map((i) => Math.max((lado * lado * i.area) / (a * a), (a * a) / (lado * lado * i.area))));
  };
  const blocos: Bloco[] = [];
  let [x, y, w, h] = [0, 0, W, H];
  while (resto.length) {
    const lado = Math.min(w, h);
    let n = 1;
    while (n < resto.length && pior(resto.slice(0, n + 1), lado) <= pior(resto.slice(0, n), lado)) n++;
    const fila = resto.slice(0, n);
    const espessura = fila.reduce((s, i) => s + i.area, 0) / lado;
    let pos = 0;
    for (const i of fila) {
      const comp = i.area / espessura;
      blocos.push(w >= h ? { indice: i.indice, x, y: y + pos, w: espessura, h: comp } : { indice: i.indice, x: x + pos, y, w: comp, h: espessura });
      pos += comp;
    }
    if (w >= h) {
      x += espessura;
      w -= espessura;
    } else {
      y += espessura;
      h -= espessura;
    }
    resto = resto.slice(n);
  }
  return blocos;
}

/** 0 = não cabe nada, 1 = cabe nome e número, 2 = cabe também a porcentagem. */
function oQueCabe(nome: string, valor: string, b: Bloco, pequeno: boolean) {
  const [letra, numero, linha, alturaNumero, folga] = pequeno ? [6.9, 10.6, 15, 23, 18] : [8, 14.2, 17, 31, 28];
  const largura = b.w - folga;
  if (valor.length * numero > largura) return 0;
  let linhas = 1;
  let atual = 0;
  for (const palavra of nome.split(' ')) {
    const tam = palavra.length * letra;
    if (tam > largura) return 0;
    if (atual && atual + letra + tam > largura) {
      linhas++;
      atual = tam;
    } else atual += (atual ? letra : 0) + tam;
  }
  const altura = linhas * linha + alturaNumero + folga - 6;
  return altura + 15 <= b.h ? 2 : altura <= b.h ? 1 : 0;
}

export function BlocosClasses({ resumo, ativa, aoEscolher }: { resumo: ResumoClasse[]; ativa: number | null; aoEscolher: (indice: number) => void }) {
  const [medida, setMedida] = useState<Medida>('clientes');
  const [largura, setLargura] = useState(1300);
  const [dica, setDica] = useState<{ indice: number; x: number; y: number; w: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const obs = new ResizeObserver(([e]) => setLargura(Math.round(e.contentRect.width)));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const pequeno = largura < 600;
  const altura = pequeno ? 440 : 420;
  const totais = { clientes: resumo.reduce((s, r) => s + r.clientes, 0), valor: resumo.reduce((s, r) => s + r.valor, 0) };
  const texto = (r: ResumoClasse) => (medida === 'clientes' ? int(r.clientes) : brl(r.valor));
  const blocos = distribuir(resumo.map((r) => ({ indice: r.indice, v: r[medida] })), Math.max(largura, 1), altura).map((b) => ({
    ...b,
    cabe: oQueCabe(CLASSES[b.indice].nome, texto(resumo[b.indice]), b, pequeno),
  }));
  const semNome = blocos.filter((b) => !b.cabe);
  const maiores = [...resumo].sort((a, b) => b[medida] - a[medida]);
  const risco = resumo[CLASSES.findIndex((c) => c.nome === 'Em risco')];
  const rotulo = (r: ResumoClasse) =>
    `${CLASSES[r.indice].nome}: ${int(r.clientes)} ${r.clientes === 1 ? 'cliente' : 'clientes'}, ${parte(r.clientes, totais.clientes)} da base, ${brl(r.valor)} já gastos`;

  return (
    <div className="rfm-blocos">
      <div className="rfm-blocos-topo">
        <p>
          {medida === 'clientes' ? (
            <>
              <b>{CLASSES[maiores[0].indice].nome}</b> é a maior classificação, com {parte(maiores[0].clientes, totais.clientes)} das clientes. Depois
              vem <b>{CLASSES[maiores[1].indice].nome}</b>, com {parte(maiores[1].clientes, totais.clientes)}.
            </>
          ) : (
            <>
              <b>Em risco</b> é {parte(risco.clientes, totais.clientes)} das clientes e já trouxe <b>{parte(risco.valor, totais.valor)} do valor gasto</b> na loja.
            </>
          )}
        </p>
        <div className="segmented" role="group" aria-label="Tamanho dos blocos por">
          <button type="button" aria-pressed={medida === 'clientes'} onClick={() => setMedida('clientes')}>Clientes</button>
          <button type="button" aria-pressed={medida === 'valor'} onClick={() => setMedida('valor')}>Valor gasto</button>
        </div>
      </div>

      <div className={`rfm-mapa${pequeno ? ' pequeno' : ''}`} ref={area} style={{ height: altura }} onPointerLeave={() => setDica(null)}>
        {blocos.map((b) => {
          const r = resumo[b.indice];
          return (
            <button
              key={b.indice}
              type="button"
              className={ativa != null && ativa !== b.indice ? 'apagado' : undefined}
              aria-pressed={ativa === b.indice}
              aria-label={rotulo(r)}
              onClick={() => aoEscolher(b.indice)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setDica(b)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && setDica(b)}
              onBlur={() => setDica(null)}
              style={{
                left: `${(b.x / largura) * 100}%`,
                top: b.y,
                width: `calc(${(b.w / largura) * 100}% - 2px)`,
                height: b.h - 2,
                ['--c' as string]: CLASSES[b.indice].cor,
              }}
            >
              {b.cabe > 0 && (
                <>
                  <b>{CLASSES[b.indice].nome}</b>
                  <strong>{texto(r)}</strong>
                  {b.cabe > 1 && <span>{parte(r[medida], totais[medida])}</span>}
                </>
              )}
            </button>
          );
        })}
        {dica && <Dica r={resumo[dica.indice]} total={totais.clientes} estilo={posicaoDaDica(dica, largura, altura)} />}
      </div>

      {semNome.length > 0 && (
        <div className="rfm-sem-nome">
          <span>Blocos pequenos demais para o nome:</span>
          {semNome.map((b) => (
            <button key={b.indice} type="button" aria-pressed={ativa === b.indice} onClick={() => aoEscolher(b.indice)}>
              <i style={{ background: CLASSES[b.indice].cor }} />
              {CLASSES[b.indice].nome} <b>{texto(resumo[b.indice])}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function posicaoDaDica(b: { x: number; y: number; w: number }, largura: number, altura: number): CSSProperties {
  const L = 250;
  const direita = b.x + b.w + 8;
  // Ao lado do bloco; se não couber de nenhum lado, por cima dele
  const left = direita + L <= largura ? direita : b.x - L - 8 >= 0 ? b.x - L - 8 : Math.max(0, Math.min(b.x + 8, largura - L));
  return { left, top: Math.max(0, Math.min(b.y, altura - 190)), width: L };
}

function Dica({ r, total, estilo }: { r: ResumoClasse; total: number; estilo: CSSProperties }) {
  const c = CLASSES[r.indice];
  return (
    <div className="rfm-dica" style={estilo} aria-hidden="true">
      <b>{c.nome}</b>
      <p>{c.oQueE}</p>
      <div><span>Clientes</span><b>{int(r.clientes)} ({parte(r.clientes, total)})</b></div>
      <div><span>Já gastaram</span><b>{brl(r.valor)}</b></div>
      <div><span>Média por cliente</span><b>{brl(r.clientes ? r.valor / r.clientes : 0)}</b></div>
      <p className="fazer"><b>O que fazer:</b> {c.fazer}</p>
    </div>
  );
}
