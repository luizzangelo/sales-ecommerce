"""Extrai os dados da Loja Integrada pela API e gera data/staging/*.csv
no mesmo formato das planilhas exportadas pelo painel (LISTAR_PEDIDOS,
EXPORTAR_CLIENTES e LISTA DE PRODUTOS). Assim o transform.py roda sem
nenhuma mudança nas regras.

Pedidos e clientes ficam guardados em JSON no Postgres (tabelas li_raw_*),
para que cada execução busque na API só o que mudou desde a anterior.
Produtos, estoque e categorias são lidos inteiros a cada execução, mas só o
que mudou é gravado no banco.
"""

import hashlib
import json
import os
import re
from datetime import timedelta

import pandas as pd
from sqlalchemy import text

from cores import nomes_das_variacoes
from li_api import LojaIntegradaAPI, id_from_uri

STAGING_DIR = 'data/staging'

# Evita que uma conexão derrubada (rede, pooler) deixe o processo esperando para sempre
PG_CONNECT_ARGS = {
    'connect_timeout': 15,
    'keepalives': 1,
    'keepalives_idle': 30,
    'keepalives_interval': 10,
    'keepalives_count': 3,
}

RAW_DDL = """
CREATE TABLE IF NOT EXISTS li_raw_pedido (
    numero            INT PRIMARY KEY,
    data_modificacao  TIMESTAMP,
    payload           JSONB NOT NULL,
    sincronizado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS li_raw_cliente (
    id                BIGINT PRIMARY KEY,
    data_modificacao  TIMESTAMP,
    payload           JSONB NOT NULL,
    sincronizado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS li_sync_log (
    id                    SERIAL PRIMARY KEY,
    inicio                TIMESTAMPTZ NOT NULL DEFAULT now(),
    fim                   TIMESTAMPTZ,
    status                TEXT NOT NULL DEFAULT 'rodando',
    pedidos_atualizados   INT,
    clientes_atualizados  INT,
    requisicoes           INT,
    mensagem              TEXT
);
CREATE TABLE IF NOT EXISTS li_produto (
    id                BIGINT PRIMARY KEY,
    nome              TEXT,
    sku               TEXT,
    url               TEXT,
    ativo             BOOLEAN,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS meta_ads_mensal (
    mes               CHAR(7) PRIMARY KEY,
    gasto             NUMERIC NOT NULL DEFAULT 0,
    compras           INT,
    valor_compras     NUMERIC,
    impressoes        BIGINT,
    cliques           BIGINT,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS meta_ads_diario (
    dia               DATE PRIMARY KEY,
    gasto             NUMERIC NOT NULL DEFAULT 0,
    compras           INT,
    valor_compras     NUMERIC,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fin_config (
    id                INT PRIMARY KEY DEFAULT 1,
    dados             JSONB NOT NULL DEFAULT '{}'::jsonb,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fin_custo_fixo (
    id                SERIAL PRIMARY KEY,
    nome              TEXT NOT NULL,
    valor             NUMERIC NOT NULL,
    ordem             INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS fin_custo_peca (
    produto           TEXT PRIMARY KEY,
    nome              TEXT NOT NULL,
    custo             NUMERIC NOT NULL,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Foto principal da peça (caminho no CDN da Loja Integrada)
ALTER TABLE li_produto ADD COLUMN IF NOT EXISTS imagem TEXT;
-- Estoque de cada cor/tamanho (ou da própria peça, quando ela não tem variação)
CREATE TABLE IF NOT EXISTS li_estoque (
    id                BIGINT PRIMARY KEY,
    produto_id        BIGINT NOT NULL,
    variacao          TEXT,
    ordem             INT NOT NULL DEFAULT 0,
    ativo             BOOLEAN NOT NULL,
    quantidade        INT,
    disponivel        INT,
    reservado         INT,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Nome de cada opção de grade (ex.: Moss Green, U), para não consultar de novo
CREATE TABLE IF NOT EXISTS li_variacao_nome (
    uri               TEXT PRIMARY KEY,
    nome              TEXT NOT NULL
);
-- Disparos do agendador (/api/sync do painel), para não disparar duas vezes seguidas
CREATE TABLE IF NOT EXISTS painel_disparo (
    id                SERIAL PRIMARY KEY,
    em                TIMESTAMPTZ NOT NULL DEFAULT now(),
    disparado         BOOLEAN
);
-- 'completa' (regrava tudo, 1x por dia) ou 'incremental' (só o que mudou)
ALTER TABLE li_sync_log ADD COLUMN IF NOT EXISTS carga TEXT;
-- Preço de venda atual no site (promocional, se houver), só dos itens com estoque
ALTER TABLE li_estoque ADD COLUMN IF NOT EXISTS preco NUMERIC;
-- Google Analytics 4 (extract_ga4.py)
CREATE TABLE IF NOT EXISTS ga4_diario (
    dia               DATE PRIMARY KEY,
    sessoes           INT NOT NULL DEFAULT 0,
    engajadas         INT NOT NULL DEFAULT 0,
    usuarios          INT NOT NULL DEFAULT 0,
    novos             INT NOT NULL DEFAULT 0,
    segundos          BIGINT NOT NULL DEFAULT 0,
    visualizacoes     INT NOT NULL DEFAULT 0,
    ver_produto       INT NOT NULL DEFAULT 0,
    add_carrinho      INT NOT NULL DEFAULT 0,
    ver_carrinho      INT NOT NULL DEFAULT 0,
    checkout          INT NOT NULL DEFAULT 0,
    info_entrega      INT NOT NULL DEFAULT 0,
    info_pagamento    INT NOT NULL DEFAULT 0,
    compras           INT NOT NULL DEFAULT 0,
    receita           NUMERIC NOT NULL DEFAULT 0,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Chave igual à do seletor do painel: 2026-11, 2026-T4, 2026-S2 ou 2026
CREATE TABLE IF NOT EXISTS ga4_periodo (
    chave             TEXT PRIMARY KEY,
    usuarios          INT NOT NULL DEFAULT 0,
    novos             INT NOT NULL DEFAULT 0,
    pessoas_produto   INT NOT NULL DEFAULT 0,
    pessoas_carrinho  INT NOT NULL DEFAULT 0,
    pessoas_checkout  INT NOT NULL DEFAULT 0,
    pessoas_compra    INT NOT NULL DEFAULT 0,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ga4_recorte_mensal (
    mes               CHAR(7) NOT NULL,
    recorte           TEXT NOT NULL,
    valor             TEXT NOT NULL,
    sessoes           INT NOT NULL DEFAULT 0,
    engajadas         INT NOT NULL DEFAULT 0,
    segundos          BIGINT NOT NULL DEFAULT 0,
    visualizacoes     INT NOT NULL DEFAULT 0,
    usuarios          INT NOT NULL DEFAULT 0,
    carrinhos         INT NOT NULL DEFAULT 0,
    compras           INT NOT NULL DEFAULT 0,
    receita           NUMERIC NOT NULL DEFAULT 0,
    atualizado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (mes, recorte, valor)
);
-- Versão deste DDL já aplicada no banco (ver garantir_tabelas)
CREATE TABLE IF NOT EXISTS li_schema_versao (
    id                INT PRIMARY KEY,
    versao            TEXT NOT NULL
);
-- Só o painel e o pipeline leem (conexão direta ao Postgres, dono das tabelas).
-- RLS ligado e sem políticas fecha o acesso pela API pública do Supabase
ALTER TABLE li_raw_pedido ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_raw_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_sync_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_produto ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_ads_mensal ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_ads_diario ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_custo_fixo ENABLE ROW LEVEL SECURITY;
ALTER TABLE fin_custo_peca ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE painel_disparo ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_variacao_nome ENABLE ROW LEVEL SECURITY;
ALTER TABLE li_schema_versao ENABLE ROW LEVEL SECURITY;
ALTER TABLE ga4_diario ENABLE ROW LEVEL SECURITY;
ALTER TABLE ga4_periodo ENABLE ROW LEVEL SECURITY;
ALTER TABLE ga4_recorte_mensal ENABLE ROW LEVEL SECURITY;
"""


# ============================================================
# ARMAZENAMENTO BRUTO (Postgres)
# ============================================================

def garantir_tabelas(engine):
    """Aplica o DDL só quando ele muda. Cada comando de estrutura faz a API do
    Supabase recarregar o esquema inteiro, então repeti-los a cada
    sincronização esgota o processamento do banco."""
    versao = hashlib.md5(RAW_DDL.encode()).hexdigest()
    with engine.begin() as conn:
        if conn.execute(text("SELECT to_regclass('public.li_schema_versao') IS NOT NULL")).scalar():
            if conn.execute(text('SELECT versao FROM li_schema_versao WHERE id = 1')).scalar() == versao:
                return
        for stmt in RAW_DDL.split(';'):
            if stmt.strip():
                conn.execute(text(stmt))
        conn.execute(
            text('INSERT INTO li_schema_versao (id, versao) VALUES (1, :v) '
                 'ON CONFLICT (id) DO UPDATE SET versao = EXCLUDED.versao'),
            {'v': versao},
        )


def ultimo_sync_ok(engine):
    with engine.connect() as conn:
        return conn.execute(
            # 'sem_carga' também conta: os dados brutos foram sincronizados
            text("SELECT max(inicio) FROM li_sync_log WHERE status IN ('ok', 'sem_carga')")
        ).scalar()


def ultima_carga_ok(engine):
    """Início da última sincronização que chegou até as tabelas do painel.
    Só depois dela há dados brutos por carregar, mesmo que uma execução no
    meio do caminho tenha falhado."""
    with engine.connect() as conn:
        return conn.execute(text("SELECT max(inicio) FROM li_sync_log WHERE status = 'ok'")).scalar()


def _igual(a, b):
    if a == b:
        return True
    if a is None or b is None:
        return False
    try:
        return float(a) == float(b)
    except (TypeError, ValueError):
        return False


def gravar_diferencas(conn, tabela, chave, colunas, linhas, apagar=False, extra=''):
    """Grava só as linhas novas ou alteradas (e, com `apagar`, remove as que
    sumiram). Devolve quantas linhas foram gravadas e removidas."""
    novas = {}
    for l in linhas:
        novas.setdefault(l[chave], l)
    atuais = {
        r[0]: r[1:]
        for r in conn.execute(text(f"SELECT {chave}, {', '.join(colunas)} FROM {tabela}"))
    }
    sobrando = [k for k in atuais if k not in novas] if apagar else []
    if sobrando:
        conn.execute(text(f'DELETE FROM {tabela} WHERE {chave} = ANY(:ids)'), {'ids': sobrando})
    mudou = [
        {c: l[c] for c in (chave, *colunas)}
        for k, l in novas.items()
        if k not in atuais or not all(_igual(l[c], v) for c, v in zip(colunas, atuais[k]))
    ]
    # UPDATE + INSERT em vez de ON CONFLICT: dim_produto não tem chave em produção
    alterar = [l for l in mudou if l[chave] in atuais]
    inserir = [l for l in mudou if l[chave] not in atuais]
    if alterar:
        conn.execute(
            text(f"UPDATE {tabela} SET {', '.join(f'{c} = :{c}' for c in colunas)}{extra} "
                 f'WHERE {chave} = :{chave}'),
            alterar,
        )
    if inserir:
        conn.execute(
            text(f"INSERT INTO {tabela} ({chave}, {', '.join(colunas)}) "
                 f"VALUES (:{chave}, {', '.join(':' + c for c in colunas)})"),
            inserir,
        )
    return len(mudou), len(sobrando)


def _mods_existentes(engine, tabela, chave):
    with engine.connect() as conn:
        rows = conn.execute(text(f'SELECT {chave}, data_modificacao FROM {tabela}'))
        return {r[0]: r[1] for r in rows}


def _upsert(engine, tabela, chave, registros):
    if not registros:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                f"""
                INSERT INTO {tabela} ({chave}, data_modificacao, payload, sincronizado_em)
                VALUES (:chave, :dm, CAST(:payload AS JSONB), now())
                ON CONFLICT ({chave}) DO UPDATE
                   SET data_modificacao = EXCLUDED.data_modificacao,
                       payload = EXCLUDED.payload,
                       sincronizado_em = now()
                """
            ),
            [
                {'chave': k, 'dm': dm, 'payload': json.dumps(p, ensure_ascii=False)}
                for k, dm, p in registros
            ],
        )


def _ts(valor):
    if not valor:
        return None
    return pd.Timestamp(valor).to_pydatetime().replace(tzinfo=None)


def sincronizar_pedidos(api, engine, desde=None):
    """Busca os pedidos alterados desde `desde` (ou todos) e grava os detalhes."""
    params = {}
    if desde is not None:
        # Margem de 1 dia para não perder nada por fuso ou atraso da API
        params['since_atualizado'] = (desde - timedelta(days=1)).strftime('%Y-%m-%dT%H:%M:%S')

    existentes = _mods_existentes(engine, 'li_raw_pedido', 'numero')
    pendentes = []
    for resumo in api.paginate('/pedido/search/', **params):
        numero = resumo['numero']
        dm = _ts(resumo.get('data_modificacao'))
        if numero in existentes and existentes[numero] and dm and existentes[numero] >= dm:
            continue
        pendentes.append((numero, dm))

    print(f'   {len(pendentes)} pedidos para baixar')
    return _baixar_detalhes(
        api, engine, 'li_raw_pedido', 'numero', pendentes,
        lambda numero: f'/pedido/{numero}', 'pedidos',
    )


def _baixar_detalhes(api, engine, tabela, chave, pendentes, caminho, rotulo):
    lote, total = [], 0
    chaves = [k for k, _ in pendentes]
    for (k, dm), detalhe in zip(pendentes, api.get_many([caminho(k) for k in chaves])):
        lote.append((k, _ts(detalhe.get('data_modificacao')) or dm, detalhe))
        total += 1
        if len(lote) >= 50:
            _upsert(engine, tabela, chave, lote)
            print(f'   … {total}/{len(pendentes)} {rotulo}')
            lote = []
    _upsert(engine, tabela, chave, lote)
    return total


def sincronizar_clientes(api, engine, desde=None):
    """Clientes em ordem de modificação decrescente; para ao alcançar `desde`."""
    corte = (desde - timedelta(days=1)).replace(tzinfo=None) if desde is not None else None
    existentes = _mods_existentes(engine, 'li_raw_cliente', 'id')
    pendentes = []
    for resumo in api.paginate('/cliente/', parallel=False, order_by='-data_modificacao'):
        dm = _ts(resumo.get('data_modificacao'))
        if corte is not None and dm is not None and dm < corte:
            break
        cid = resumo['id']
        if cid in existentes and existentes[cid] and dm and existentes[cid] >= dm:
            continue
        pendentes.append((cid, dm))

    print(f'   {len(pendentes)} clientes para baixar')
    return _baixar_detalhes(
        api, engine, 'li_raw_cliente', 'id', pendentes,
        lambda cid: f'/cliente/{cid}', 'clientes',
    )


def _carregar_raw(engine, tabela):
    with engine.connect() as conn:
        return [r[0] for r in conn.execute(text(f'SELECT payload FROM {tabela}'))]


def _so_cpf(valores):
    limpos = (re.sub(r'\D', '', str(v)) for v in valores if v)
    return {c.zfill(11) for c in limpos if c}


def _carregar_raw_alterado(engine, desde):
    """Pedidos e clientes gravados desde a última carga, mais o que depende
    deles: os outros pedidos e o cadastro dos mesmos CPFs, para o transform.py
    chegar ao mesmo resultado da carga completa."""
    with engine.connect() as conn:
        pedidos = {r[0]: r[1] for r in conn.execute(
            text('SELECT numero, payload FROM li_raw_pedido WHERE sincronizado_em >= :d'), {'d': desde})}
        clientes = {r[0]: r[1] for r in conn.execute(
            text('SELECT id, payload FROM li_raw_cliente WHERE sincronizado_em >= :d'), {'d': desde})}
        n_pedidos, n_clientes = len(pedidos), len(clientes)

        cpfs_pedidos = _so_cpf(
            (p.get('endereco_entrega') or {}).get('cpf') or (p.get('cliente') or {}).get('cpf')
            for p in pedidos.values()
        )
        cpfs = cpfs_pedidos | _so_cpf(c.get('cpf') for c in clientes.values())
        if cpfs_pedidos:
            pedidos.update((r[0], r[1]) for r in conn.execute(
                text('SELECT numero, payload FROM li_raw_pedido WHERE numero IN '
                     '(SELECT pedido_numero FROM fato_vendas WHERE CAST(cpf_cliente AS BIGINT) = ANY(:cpfs))'),
                {'cpfs': sorted(int(c) for c in cpfs_pedidos)}))
        if cpfs:
            clientes.update((r[0], r[1]) for r in conn.execute(
                text(r"""SELECT id, payload FROM li_raw_cliente
                         WHERE lpad(regexp_replace(payload->>'cpf', '\D', '', 'g'), 11, '0') = ANY(:cpfs)"""),
                {'cpfs': sorted(cpfs)}))
    print(f'   {n_pedidos} pedidos e {n_clientes} clientes alterados desde a última carga')
    return list(pedidos.values()), list(clientes.values())


# ============================================================
# CONVERSÃO PARA O FORMATO DAS PLANILHAS
# ============================================================

def _br_datahora(valor):
    if not valor:
        return None
    return pd.Timestamp(valor).strftime('%d/%m/%Y %H:%M:%S')


def _br_data(valor):
    # DD/MM/AAAA: o transform.py lê as datas com dayfirst=True
    if not valor:
        return None
    return pd.Timestamp(valor).strftime('%d/%m/%Y')


def _num(valor):
    if valor is None or valor == '':
        return None
    f = float(valor)
    return int(f) if f.is_integer() else f


def _primeiro(lista):
    return lista[0] if lista else {}


def pedidos_para_planilha(pedidos):
    linhas = []
    for p in pedidos:
        cli = p.get('cliente') or {}
        ent = p.get('endereco_entrega') or {}
        pag = _primeiro(p.get('pagamentos'))
        env = _primeiro(p.get('envios'))

        itens = [
            {
                'id': it.get('id'),
                'linha': it.get('linha'),
                'produto_id': id_from_uri((it.get('produto') or {}).get('resource_uri')
                                          if isinstance(it.get('produto'), dict)
                                          else it.get('produto')),
                'id_externo': None,
                'produto_id_pai': id_from_uri(it.get('produto_pai')),
                'sku': it.get('sku'),
                'quantidade': _num(it.get('quantidade')),
                'nome': it.get('nome'),
                'tipo': it.get('tipo'),
                'preco_cheio': _num(it.get('preco_cheio')),
                'preco_custo': _num(it.get('preco_custo')),
                'preco_venda': _num(it.get('preco_venda')),
                'preco_promocional': _num(it.get('preco_promocional')),
                'preco_subtotal': _num(it.get('preco_subtotal')),
            }
            for it in (p.get('itens') or [])
        ]

        linhas.append({
            'CLIENTE_EMAIL': cli.get('email'),
            'PEDIDO_NUMERO': p.get('numero'),
            'PEDIDO_SITUACAO': (p.get('situacao') or {}).get('nome'),
            'PAGAMENTO_NOME': (pag.get('forma_pagamento') or {}).get('nome'),
            'ENVIO_NOME': (env.get('forma_envio') or {}).get('nome'),
            'PEDIDO_VALOR_SUBTOTAL': p.get('valor_subtotal'),
            'PEDIDO_VALOR_ENVIO': p.get('valor_envio'),
            'PEDIDO_VALOR_DESCONTO': p.get('valor_desconto'),
            'PEDIDO_VALOR_TOTAL': p.get('valor_total'),
            'PEDIDO_PESO_REAL': p.get('peso_real'),
            'PEDIDO_DATA_CRIACAO': _br_datahora(p.get('data_criacao')),
            'ENDERECO_ENTREGA_NOME': ent.get('nome'),
            'ENDERECO_ENTREGA_TIPO': ent.get('tipo'),
            'ENDERECO_ENTREGA_CPF': ent.get('cpf') or cli.get('cpf'),
            'ENDERECO_ENTREGA_CNPJ': ent.get('cnpj'),
            'ENDERECO_ENTREGA_RAZAO_SOCIAL': ent.get('razao_social'),
            'ENDERECO_ENTREGA_IE': ent.get('ie'),
            'CLIENTE_TELEFONE_PRINCIPAL': cli.get('telefone_principal'),
            'CLIENTE_TELEFONE_COMERCIAL': cli.get('telefone_comercial'),
            'CLIENTE_TELEFONE_CELULAR': cli.get('telefone_celular'),
            'ENDERECO_ENTREGA_ENDERECO': ent.get('endereco'),
            'ENDERECO_ENTREGA_NUMERO': ent.get('numero'),
            'ENDERECO_ENTREGA_COMPLEMENTO': ent.get('complemento'),
            'ENDERECO_ENTREGA_REFERENCIA': ent.get('referencia'),
            'ENDERECO_ENTREGA_BAIRRO': ent.get('bairro'),
            'ENDERECO_ENTREGA_CIDADE': ent.get('cidade'),
            'ENDERECO_ENTREGA_ESTADO': ent.get('estado'),
            'ENDERECO_ENTREGA_CEP': ent.get('cep'),
            'ENDERECO_PAGAMENTO_NOME': ent.get('nome'),
            'UTM_CAMPAIGN': p.get('utm_campaign'),
            'ITEMS_JSON': json.dumps(itens, ensure_ascii=False),
            'PEDIDO_OBSERVACAO': p.get('cliente_obs'),
        })

    df = pd.DataFrame(linhas)
    return df.sort_values('PEDIDO_NUMERO', ascending=False).reset_index(drop=True)


def clientes_para_planilha(clientes):
    linhas = []
    for c in clientes:
        enderecos = [e for e in (c.get('enderecos') or []) if isinstance(e, dict)]
        end = next((e for e in enderecos if e.get('principal')), _primeiro(enderecos))
        linhas.append({
            'id': c.get('id'),
            'email': c.get('email'),
            'nome': c.get('nome'),
            'grupo': (c.get('grupo') or {}).get('nome') if isinstance(c.get('grupo'), dict) else c.get('grupo'),
            'ativo': None,
            'sexo': c.get('sexo'),
            'data-nascimento': _br_data(c.get('data_nascimento')),
            'tipo': c.get('tipo'),
            'rg': c.get('rg'),
            'cpf': c.get('cpf'),
            'cnpj': c.get('cnpj'),
            'razao-social': c.get('razao_social'),
            'ie': c.get('ie'),
            'telefone-principal': c.get('telefone_principal'),
            'telefone-comercial': c.get('telefone_comercial'),
            'telefone-celular': c.get('telefone_celular'),
            'endereco': end.get('endereco'),
            'numero': end.get('numero'),
            'complemento': end.get('complemento'),
            'referencia': end.get('referencia'),
            'bairro': end.get('bairro'),
            'cidade': end.get('cidade'),
            'estado': end.get('estado'),
            'cep': end.get('cep'),
            'pais': end.get('pais'),
            'data-criacao': _br_datahora(c.get('data_criacao')),
            'situacao': None,
        })
    df = pd.DataFrame(linhas)
    return df.sort_values('id').reset_index(drop=True)


TIPO_PRODUTO = {
    'normal': 'sem-variacao',
    'atributo': 'com-variacao',
    'atributo_opcao': 'variacao',
}


def produtos_para_planilha(api):
    categorias = {c['id']: c for c in api.paginate('/categoria/')}

    def nome_raiz(cat_uri):
        cid = id_from_uri(cat_uri)
        visitados = set()
        while cid in categorias and categorias[cid].get('categoria_pai') and cid not in visitados:
            visitados.add(cid)
            cid = id_from_uri(categorias[cid]['categoria_pai'])
        return categorias.get(cid, {}).get('nome')

    estoques = {id_from_uri(e.get('produto')): e for e in api.paginate('/produto_estoque/')}
    estoque = {pid: e.get('quantidade') for pid, e in estoques.items()}
    produtos = [p for p in api.paginate('/produto/') if not p.get('removido')]

    sku_por_id = {p['id']: p.get('sku') for p in produtos}
    pai_por_filho = {}
    for p in produtos:
        for filho in p.get('filhos') or []:
            pai_por_filho[id_from_uri(filho)] = p.get('sku')

    linhas = []
    for p in produtos:
        cats = p.get('categorias') or []
        sku_pai = pai_por_filho.get(p['id'])
        if sku_pai is None and p.get('pai'):
            sku_pai = sku_por_id.get(id_from_uri(p['pai']))
        linhas.append({
            'id': p['id'],
            'tipo': TIPO_PRODUTO.get(p.get('tipo'), p.get('tipo')),
            'sku-pai': sku_pai,
            'sku': p.get('sku'),
            'ativo': 'S' if p.get('ativo') else 'N',
            'nome': p.get('nome'),
            'estoque-quantidade': estoque.get(p['id'], 0),
            'categoria-nome-nivel-1': nome_raiz(cats[0]) if cats else None,
        })
    df = pd.DataFrame(linhas)
    return df.sort_values('id').reset_index(drop=True), produtos, estoques


def _nomes_variacoes(api, engine, uris):
    """Nome de cada opção de grade (cor, tamanho). Guarda no banco para só
    consultar a API quando aparece uma opção nova."""
    with engine.connect() as conn:
        nomes = dict(conn.execute(text('SELECT uri, nome FROM li_variacao_nome')).fetchall())
    faltando = sorted(u for u in uris if u not in nomes)
    novos = []
    for uri, r in zip(faltando, api.get_many([u.replace('/api/v1', '', 1) for u in faltando])):
        if (r.get('nome') or '').strip():
            novos.append({'uri': uri, 'nome': r['nome'].strip()})
    if novos:
        with engine.begin() as conn:
            conn.execute(
                text('INSERT INTO li_variacao_nome (uri, nome) VALUES (:uri, :nome) '
                     'ON CONFLICT (uri) DO UPDATE SET nome = EXCLUDED.nome'),
                novos,
            )
        nomes.update({n['uri']: n['nome'] for n in novos})
    return nomes


def _precos_de_venda(api, ids):
    """Preço atual no site: o promocional, quando há, ou o cheio. Pede os itens
    pelo id porque a listagem /produto_preco/ repete e pula itens entre páginas."""
    lotes = [ids[i:i + 20] for i in range(0, len(ids), 20)]
    precos = {}
    for r in api.get_many([f"/produto_preco/set/{';'.join(map(str, lote))}/" for lote in lotes]):
        for o in r.get('objects', []):
            preco = float(o.get('promocional') or 0) or float(o.get('cheio') or 0)
            if preco > 0:
                precos[id_from_uri(o['produto'])] = preco
    return precos


def salvar_estoque(api, engine, produtos, estoques):
    """Estoque de cada cor/tamanho das peças, para a tabela de estoque do painel.
    Na Loja Integrada o estoque fica nas variações; a peça com variação tem 0."""
    por_id = {p['id']: p for p in produtos}
    linhas = []
    for p in produtos:
        if p.get('tipo') == 'atributo_opcao' or not (p.get('nome') or '').strip():
            continue
        filhos = [por_id.get(id_from_uri(f)) for f in p.get('filhos') or []] if p.get('tipo') == 'atributo' else [p]
        for ordem, f in enumerate(x for x in filhos if x):
            e = estoques.get(f['id'], {})
            linhas.append({
                'id': f['id'],
                'produto_id': p['id'],
                'ordem': ordem,
                'ativo': bool(f.get('ativo')),
                'quantidade': e.get('quantidade'),
                'disponivel': e.get('quantidade_disponivel', e.get('quantidade')),
                'reservado': e.get('quantidade_reservada'),
                'uris': (f.get('variacoes') or []) if f is not p else [],
                'sku': f.get('sku') or '',
            })

    # Só busca nomes das variações ativas de peças ativas (as que aparecem no painel)
    ativos = {p['id'] for p in produtos if p.get('ativo')}
    uris = {u for l in linhas if l['ativo'] and l['produto_id'] in ativos for u in l['uris']}
    nomes = _nomes_variacoes(api, engine, uris)
    sku_pai = {p['id']: p.get('sku') or '' for p in produtos}
    por_peca = {}
    for l in linhas:
        por_peca.setdefault(l['produto_id'], []).append(l)
    for pid, grupo in por_peca.items():
        variacoes = [([nomes[u] for u in l['uris'] if u in nomes], l['sku']) for l in grupo]
        for l, rotulo in zip(grupo, nomes_das_variacoes(variacoes, sku_pai.get(pid))):
            sku = l.pop('sku')
            l.pop('uris')
            l['variacao'] = rotulo or (None if l['id'] == l['produto_id'] else sku)

    colunas = ['produto_id', 'variacao', 'ordem', 'ativo', 'quantidade', 'disponivel', 'reservado']
    com_estoque = [l for l in linhas
                   if l['ativo'] and l['produto_id'] in ativos and (l['disponivel'] or 0) > 0]
    try:
        # Variação sem preço próprio usa o da peça
        precos = _precos_de_venda(api, sorted({l[c] for l in com_estoque for c in ('id', 'produto_id')}))
        for l in linhas:
            l['preco'] = None
        for l in com_estoque:
            l['preco'] = precos.get(l['id']) or precos.get(l['produto_id'])
        colunas.append('preco')
    except Exception as e:
        # O preço só alimenta o total do estoque: sem ele, mantém o da última vez
        print(f'⚠️  Preços não atualizados: {type(e).__name__}')

    with engine.begin() as conn:
        return gravar_diferencas(
            conn, 'li_estoque', 'id', colunas,
            linhas, apagar=True, extra=', atualizado_em = now()',
        )


def salvar_imagens(api, engine):
    """Foto principal de cada peça, para a tabela de estoque do painel."""
    melhor = {}
    for im in api.paginate('/produto_imagem/'):
        pid = id_from_uri(im.get('produto'))
        if not pid or not im.get('caminho'):
            continue
        chave = (0 if im.get('principal') else 1, im.get('posicao') or 0)
        if pid not in melhor or chave < melhor[pid][0]:
            melhor[pid] = (chave, im['caminho'])
    if not melhor:
        return 0
    with engine.begin() as conn:
        atuais = dict(conn.execute(text('SELECT id, imagem FROM li_produto')).fetchall())
        mudou = [{'id': pid, 'imagem': cam} for pid, (_, cam) in melhor.items()
                 if pid in atuais and atuais[pid] != cam]
        if mudou:
            conn.execute(text('UPDATE li_produto SET imagem = :imagem WHERE id = :id'), mudou)
    return len(mudou)


def salvar_produtos(engine, produtos):
    """Guarda nome e link de cada produto principal (as variações não têm nome),
    para o painel abrir a peça no site."""
    linhas = [
        {
            'id': p['id'],
            'nome': (p.get('nome') or '').strip(),
            'sku': p.get('sku'),
            'url': p.get('url'),
            'ativo': bool(p.get('ativo')),
        }
        for p in produtos
        if (p.get('nome') or '').strip() and p.get('tipo') != 'atributo_opcao'
    ]
    if not linhas:
        return 0
    with engine.begin() as conn:
        return gravar_diferencas(
            conn, 'li_produto', 'id', ('nome', 'sku', 'url', 'ativo'),
            linhas, extra=', atualizado_em = now()',
        )[0]


# ============================================================
# EXECUÇÃO
# ============================================================

def gerar_staging(engine, carga_completa=True):
    """Pedidos e clientes para o transform.py: todos ou só os que mudaram
    desde a última carga."""
    if carga_completa:
        pedidos, clientes = _carregar_raw(engine, 'li_raw_pedido'), _carregar_raw(engine, 'li_raw_cliente')
    else:
        pedidos, clientes = _carregar_raw_alterado(engine, ultima_carga_ok(engine))
    # Sem nenhum registro, gera a planilha só com o cabeçalho
    df_pedidos = pedidos_para_planilha(pedidos or [{}]).iloc[:len(pedidos)]
    df_clientes = clientes_para_planilha(clientes or [{}]).iloc[:len(clientes)]

    os.makedirs(STAGING_DIR, exist_ok=True)
    df_pedidos.to_csv(f'{STAGING_DIR}/pedidos.csv', index=False)
    df_clientes.to_csv(f'{STAGING_DIR}/clientes.csv', index=False)
    print(f'✅ Staging ({"completo" if carga_completa else "incremental"}): '
          f'{len(df_pedidos)} pedidos, {len(df_clientes)} clientes')


def extrair(engine, completo=False, carga_completa=True):
    api = LojaIntegradaAPI()
    garantir_tabelas(engine)

    desde = None if completo else ultimo_sync_ok(engine)
    print('🔄 Sincronizando pedidos' + (f' alterados desde {desde:%d/%m/%Y %H:%M}' if desde else ' (carga completa)'))
    n_pedidos = sincronizar_pedidos(api, engine, desde)
    print(f'✅ {n_pedidos} pedidos novos/alterados')

    print('🔄 Sincronizando clientes')
    n_clientes = sincronizar_clientes(api, engine, desde)
    print(f'✅ {n_clientes} clientes novos/alterados')

    print('🔄 Lendo produtos, estoque e categorias')
    df_produtos, produtos, estoques = produtos_para_planilha(api)
    print(f'✅ {salvar_produtos(engine, produtos)} links de produtos atualizados')
    gravados, removidos = salvar_estoque(api, engine, produtos, estoques)
    print(f'✅ {gravados} itens de estoque (cores/tamanhos) atualizados, {removidos} removidos')
    print(f'✅ {salvar_imagens(api, engine)} fotos de produtos atualizadas')

    os.makedirs(STAGING_DIR, exist_ok=True)
    df_produtos.to_csv(f'{STAGING_DIR}/produtos.csv', index=False)
    gerar_staging(engine, carga_completa)
    print(f'✅ {len(df_produtos)} produtos no staging ({api.requests_made} requisições)')
    return {
        'pedidos_atualizados': n_pedidos,
        'clientes_atualizados': n_clientes,
        'requisicoes': api.requests_made,
    }
