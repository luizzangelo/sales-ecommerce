
import os

import pandas as pd
from dotenv import load_dotenv
from sqlalchemy import create_engine, text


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

df_dim_cliente = pd.read_csv(
    'data/processed/dim_cliente.csv',
    dtype={'cpf': 'string'}
)

df_dim_produto = pd.read_csv(
    'data/processed/dim_produto.csv'
)

df_fato_vendas = pd.read_csv(
    'data/processed/fato_vendas.csv',
    dtype={'cpf_cliente': 'string'}
)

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
# 5. EXECUTAR CARGA NOS DOIS BANCOS
# ============================================================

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
