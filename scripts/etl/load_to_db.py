
import os
import sys

import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from extract_api import gravar_diferencas


# ============================================================
# 1. CARREGAR VARIÁVEIS DE AMBIENTE
# ============================================================

load_dotenv()

# O Postgres local é opcional (no GitHub Actions só existe o Supabase)
engine_local = (
    create_engine(os.getenv('DB_CONN_STRING'), hide_parameters=True,
                  connect_args={'connect_timeout': 10})
    if os.getenv('DB_CONN_STRING')
    else None
)

engine_supabase = create_engine(
    os.getenv('DB_SUPABASE_CONN_STRING'),
    hide_parameters=True,  # erros não exibem dados de clientes nos logs
    connect_args={
        'connect_timeout': 15,
        'keepalives': 1,
        'keepalives_idle': 30,
        'keepalives_interval': 10,
        'keepalives_count': 3,
    },
)


# ============================================================
# 2. CARREGAR ARQUIVOS PROCESSADOS
# ============================================================

# Lidos como texto para CEP, telefone e número não virarem número
TEXTO = {c: str for c in (
    'email', 'nome', 'cpf', 'telefone_celular', 'endereco', 'bairro', 'cidade', 'estado', 'cep',
    'sku', 'sku_pai', 'categoria', 'cpf_cliente', 'cliente_email', 'pedido_situacao',
    'pagamento_nome', 'envio_nome', 'endereco_entrega_nome', 'endereco_entrega_telefone_celular',
    'endereco_entrega_logradouro', 'endereco_entrega_numero', 'endereco_entrega_bairro',
    'endereco_entrega_cidade', 'endereco_entrega_cep', 'produto_nome', 'produto_sku',
)}


def ler(nome):
    return pd.read_csv(f'data/processed/{nome}.csv', dtype=TEXTO)


df_dim_cliente = ler('dim_cliente')
df_dim_produto = ler('dim_produto')
df_fato_vendas = ler('fato_vendas')

print('✅ Arquivos processados carregados')


# ============================================================
# 3. VALIDAR CPFs ANTES DA CARGA
# ============================================================

cpfs_clientes = set(
    df_dim_cliente['cpf'].dropna()
)

cpfs_vendas = set(
    df_fato_vendas['cpf_cliente'].dropna()
)

cpfs_ausentes = cpfs_vendas - cpfs_clientes

if cpfs_ausentes:

    raise ValueError(
        f'❌ Carga interrompida. '
        f'Existem {len(cpfs_ausentes)} CPFs '
        f'na fato_vendas que não estão '
        f'na dim_cliente: {cpfs_ausentes}'
    )

if df_fato_vendas['cpf_cliente'].isna().any():

    raise ValueError(
        '❌ Carga interrompida: '
        'existem vendas sem CPF.'
    )

print('✅ Todos os CPFs das vendas possuem cliente')


# ============================================================
# 4. FUNÇÃO PARA CARREGAR CADA BANCO
# ============================================================

def carregar_banco(engine, nome_banco):

    print(f'\n🔄 Iniciando carga no {nome_banco}')

    try:

        # Todas as operações ficam na mesma transação
        with engine.begin() as conn:

            # --------------------------------------------
            # LIMPAR DADOS EXISTENTES
            # --------------------------------------------

            conn.execute(
                text('DELETE FROM fato_vendas;')
            )

            conn.execute(
                text('DELETE FROM dim_produto;')
            )

            conn.execute(
                text('DELETE FROM dim_cliente;')
            )

            print('✅ Tabelas antigas limpas')


            # --------------------------------------------
            # CARREGAR DIMENSÃO CLIENTE PRIMEIRO
            # --------------------------------------------

            df_dim_cliente.to_sql(
                'dim_cliente',
                con=conn,
                if_exists='append',
                index=False,
                chunksize=1000
            )

            print(
                f'✅ dim_cliente: '
                f'{len(df_dim_cliente)} registros'
            )


            # --------------------------------------------
            # CARREGAR DIMENSÃO PRODUTO
            # --------------------------------------------

            df_dim_produto.to_sql(
                'dim_produto',
                con=conn,
                if_exists='append',
                index=False,
                chunksize=1000
            )

            print(
                f'✅ dim_produto: '
                f'{len(df_dim_produto)} registros'
            )


            # --------------------------------------------
            # CARREGAR FATO VENDAS POR ÚLTIMO
            # --------------------------------------------

            df_fato_vendas.to_sql(
                'fato_vendas',
                con=conn,
                if_exists='append',
                index=False,
                chunksize=1000
            )

            print(
                f'✅ fato_vendas: '
                f'{len(df_fato_vendas)} registros'
            )

        # O commit acontece ao sair do bloco engine.begin()
        print(
            f'\n✅ Carga concluída no {nome_banco}'
        )

    except Exception as e:

        # A transação é revertida automaticamente
        print(
            f'\n❌ Erro na carga do {nome_banco}'
        )

        print(
            'As alterações desta carga foram revertidas.'
        )

        print(f'Detalhes: {e}')

        raise


# ============================================================
# 5. CARGA INCREMENTAL (só os pedidos, clientes e produtos que mudaram)
# ============================================================

def registros(df):
    return df.astype(object).where(df.notna(), None).to_dict('records')


def carregar_alterados(engine):
    # Todos os pedidos do staging, inclusive os que ficaram sem nenhum item
    pedidos = [int(n) for n in pd.read_csv(
        'data/staging/pedidos.csv', usecols=['PEDIDO_NUMERO'])['PEDIDO_NUMERO']]
    colunas = [c for c in df_dim_cliente.columns if c != 'cpf']

    with engine.begin() as conn:
        n_produtos, _ = gravar_diferencas(
            conn, 'dim_produto', 'id_produto',
            [c for c in df_dim_produto.columns if c != 'id_produto'],
            registros(df_dim_produto),
        )
        if len(df_dim_cliente):
            # Em produção o CPF é número (sem os zeros do começo) e a tabela não
            # tem chave: compara como número e separa quem já existe de quem é novo
            clientes = [{**c, 'n': int(c['cpf'])} for c in registros(df_dim_cliente)]
            existentes = {r[0] for r in conn.execute(
                text('SELECT CAST(cpf AS BIGINT) FROM dim_cliente WHERE CAST(cpf AS BIGINT) = ANY(:n)'),
                {'n': [c['n'] for c in clientes]})}
            alterar = [c for c in clientes if c['n'] in existentes]
            inserir = [c for c in clientes if c['n'] not in existentes]
            if alterar:
                conn.execute(
                    text(f"UPDATE dim_cliente SET {', '.join(f'{c} = :{c}' for c in colunas)} "
                         'WHERE CAST(cpf AS BIGINT) = :n'),
                    alterar,
                )
            if inserir:
                conn.execute(
                    text(f"INSERT INTO dim_cliente (cpf, {', '.join(colunas)}) "
                         f"VALUES (:cpf, {', '.join(':' + c for c in colunas)})"),
                    inserir,
                )
        if pedidos:
            conn.execute(text('DELETE FROM fato_vendas WHERE pedido_numero = ANY(:n)'), {'n': pedidos})
        if len(df_fato_vendas):
            df_fato_vendas.to_sql('fato_vendas', con=conn, if_exists='append', index=False, chunksize=1000)

    print(f'✅ Carga incremental: {len(pedidos)} pedidos ({len(df_fato_vendas)} itens), '
          f'{len(df_dim_cliente)} clientes e {n_produtos} produtos gravados')


# ============================================================
# 6. EXECUTAR
# ============================================================

if os.getenv('CARGA') == 'incremental':
    try:
        carregar_alterados(engine_supabase)
    except IntegrityError as e:
        # Ex.: dois produtos trocaram de SKU. O pipeline refaz com a carga completa
        print(f'⚠️  Carga incremental em conflito com o banco: {type(e.orig).__name__}')
        sys.exit(3)
    print('\n✅ Processo de carga finalizado')
    sys.exit(0)

# Carga completa nos dois bancos

carregar_banco(
    engine_supabase,
    'Supabase'
)

if engine_local is not None:
    try:
        carregar_banco(
            engine_local,
            'Postgres local'
        )
    except Exception:
        # O Supabase (usado pelo dashboard) já foi atualizado;
        # uma falha no banco local não deve derrubar o pipeline.
        print('⚠️  Postgres local indisponível; seguindo só com o Supabase')

print('\n✅ Processo de carga finalizado')
