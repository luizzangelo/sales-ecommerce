
import os
import json

import numpy as np
import pandas as pd


# ============================================================
# 1. CARREGAR DADOS DO STAGING
# ============================================================

# Carga incremental: o staging só traz os pedidos e clientes que mudaram
INCREMENTAL = os.getenv('CARGA') == 'incremental'

# Lidos como texto para o tipo não depender de quais linhas vieram no arquivo
# (CEP e número só com dígitos virariam número)
TEXTO_PEDIDOS = [
    'CLIENTE_EMAIL', 'PEDIDO_SITUACAO', 'PAGAMENTO_NOME', 'ENVIO_NOME',
    'ENDERECO_ENTREGA_NOME', 'ENDERECO_ENTREGA_CPF', 'CLIENTE_TELEFONE_CELULAR',
    'ENDERECO_ENTREGA_ENDERECO', 'ENDERECO_ENTREGA_NUMERO', 'ENDERECO_ENTREGA_BAIRRO',
    'ENDERECO_ENTREGA_CIDADE', 'ENDERECO_ENTREGA_CEP', 'PEDIDO_DATA_CRIACAO', 'ITEMS_JSON',
]
TEXTO_CLIENTES = [
    'email', 'nome', 'data-nascimento', 'cpf', 'telefone-celular', 'endereco',
    'bairro', 'cidade', 'estado', 'cep', 'data-criacao',
]

df_pedidos = pd.read_csv('data/staging/pedidos.csv', dtype={c: str for c in TEXTO_PEDIDOS})
df_clientes = pd.read_csv('data/staging/clientes.csv', dtype={c: str for c in TEXTO_CLIENTES})
df_produtos = pd.read_csv('data/staging/produtos.csv')

print('✅ Dados carregados do staging')


# ============================================================
# 2. FUNÇÃO PARA PADRONIZAR CPFs
# ============================================================

def normalizar_cpf(coluna):
    return (
        coluna.astype('string')
        .str.strip()
        .str.replace(r'\.0+$', '', regex=True)
        .str.replace(r'\D', '', regex=True)
        .replace('', pd.NA)
        .str.zfill(11)
    )


# ============================================================
# 3. TRATAR DIMENSÃO PRODUTO
# ============================================================

df_produtos['nome'] = df_produtos['nome'].replace('', np.nan)

df_produtos['categoria-nome-nivel-1'] = (
    df_produtos['categoria-nome-nivel-1'].replace('', np.nan)
)

# Identificar produtos pai
mask_pai = (
    df_produtos['sku-pai'].isna()
    | (df_produtos['sku-pai'] == '')
)

# Mapear nomes dos produtos pai
parent_names = (
    df_produtos.loc[mask_pai, ['sku', 'nome']]
    .set_index('sku')['nome']
    .to_dict()
)

# Mapear categorias dos produtos pai
parent_cats = (
    df_produtos.loc[
        mask_pai,
        ['sku', 'categoria-nome-nivel-1']
    ]
    .set_index('sku')['categoria-nome-nivel-1']
    .to_dict()
)

# Preencher nomes das variações
df_produtos['nome'] = df_produtos['nome'].fillna(
    df_produtos['sku-pai'].map(parent_names)
)

# Preencher categorias das variações
df_produtos['categoria-nome-nivel-1'] = (
    df_produtos['categoria-nome-nivel-1'].fillna(
        df_produtos['sku-pai'].map(parent_cats)
    )
)

# Preencher informações não encontradas
df_produtos['nome'] = df_produtos['nome'].fillna(
    'NOME NÃO ENCONTRADO'
)

df_produtos['categoria-nome-nivel-1'] = (
    df_produtos['categoria-nome-nivel-1'].fillna(
        'CATEGORIA NÃO ENCONTRADA'
    )
)

# Renomear colunas
df_produtos = df_produtos.rename(
    columns={
        'id': 'id_produto',
        'categoria-nome-nivel-1': 'categoria',
        'sku-pai': 'sku_pai',
        'estoque-quantidade': 'estoque_quantidade',
    }
)

# Selecionar colunas da dimensão
df_dim_produto = df_produtos[
    [
        'id_produto',
        'sku_pai',
        'sku',
        'nome',
        'categoria',
        'estoque_quantidade',
    ]
].copy()

print(f'✅ Dimensão produto: {len(df_dim_produto)} registros')


# ============================================================
# 4. TRATAR FATO VENDAS
# ============================================================

COLUNAS_FATO = [
    'pedido_numero',
    'cpf_cliente',
    'cliente_email',
    'pedido_situacao',
    'pagamento_nome',
    'envio_nome',
    'valor_subtotal',
    'valor_envio',
    'valor_desconto',
    'valor_total',
    'peso_real',
    'data_criacao',
    'endereco_entrega_nome',
    'endereco_entrega_telefone_celular',
    'endereco_entrega_logradouro',
    'endereco_entrega_numero',
    'endereco_entrega_bairro',
    'endereco_entrega_cidade',
    'endereco_entrega_cep',
    'produto_id',
    'produto_nome',
    'produto_sku',
    'quantidade',
    'preco_venda',
    'preco_promocional',
    'preco_custo',
]

linhas = []

for idx, row in df_pedidos.iterrows():

    try:
        lista_itens = json.loads(row['ITEMS_JSON'])

        for item in lista_itens:

            linhas.append(
                {
                    'pedido_numero': row['PEDIDO_NUMERO'],
                    'cpf_cliente': row['ENDERECO_ENTREGA_CPF'],
                    'cliente_email': row['CLIENTE_EMAIL'],
                    'pedido_situacao': row['PEDIDO_SITUACAO'],
                    'pagamento_nome': row['PAGAMENTO_NOME'],
                    'envio_nome': row['ENVIO_NOME'],
                    'valor_subtotal': row['PEDIDO_VALOR_SUBTOTAL'],
                    'valor_envio': row['PEDIDO_VALOR_ENVIO'],
                    'valor_desconto': row['PEDIDO_VALOR_DESCONTO'],
                    'valor_total': row['PEDIDO_VALOR_TOTAL'],
                    'peso_real': row['PEDIDO_PESO_REAL'],

                    'data_criacao': pd.to_datetime(
                        row['PEDIDO_DATA_CRIACAO'],
                        dayfirst=True,
                        utc=True
                    ),

                    'endereco_entrega_nome': row[
                        'ENDERECO_ENTREGA_NOME'
                    ],

                    'endereco_entrega_telefone_celular': row[
                        'CLIENTE_TELEFONE_CELULAR'
                    ],

                    'endereco_entrega_logradouro': row[
                        'ENDERECO_ENTREGA_ENDERECO'
                    ],

                    'endereco_entrega_numero': row[
                        'ENDERECO_ENTREGA_NUMERO'
                    ],

                    'endereco_entrega_bairro': row[
                        'ENDERECO_ENTREGA_BAIRRO'
                    ],

                    'endereco_entrega_cidade': row[
                        'ENDERECO_ENTREGA_CIDADE'
                    ],

                    'endereco_entrega_cep': row[
                        'ENDERECO_ENTREGA_CEP'
                    ],

                    'produto_id': item.get('produto_id'),
                    'produto_nome': item.get('nome'),
                    'produto_sku': item.get('sku'),
                    'quantidade': item.get('quantidade', 1),
                    'preco_venda': item.get('preco_venda', 0),

                    'preco_promocional': item.get(
                        'preco_promocional', 0
                    ),

                    'preco_custo': item.get('preco_custo', 0),
                }
            )

    except Exception as e:
        print(f'❌ Erro na linha {idx}: {e}')
        print(row['ITEMS_JSON'])


df_fato_vendas = pd.DataFrame(linhas)

if df_fato_vendas.empty and INCREMENTAL:
    # Nenhum pedido mudou: segue só com as colunas
    df_fato_vendas = pd.DataFrame(columns=COLUNAS_FATO)

if df_fato_vendas.empty and not INCREMENTAL:
    raise ValueError(
        'Nenhum item de pedido foi processado. '
        'Verifique a coluna ITEMS_JSON.'
    )


# ============================================================
# 5. TRATAR COLUNAS NUMÉRICAS
# ============================================================

cols_numericas = [
    'valor_subtotal',
    'valor_envio',
    'valor_desconto',
    'valor_total',
    'peso_real',
    'preco_venda',
    'preco_promocional',
    'preco_custo',
]

for col in cols_numericas:

    if col in df_fato_vendas.columns:

        df_fato_vendas[col] = (
            df_fato_vendas[col]
            .astype(str)
            .str.strip()
            .str.replace(',', '.', regex=False)
            .replace(['nan', 'None'], np.nan)
            .astype(float)
        )


# ============================================================
# 6. FILTRAR PRODUTOS EXISTENTES NA DIMENSÃO
# ============================================================

df_fato_vendas = df_fato_vendas[
    df_fato_vendas['produto_id'].isin(
        df_dim_produto['id_produto']
    )
].copy()

print(f'✅ Fato vendas: {len(df_fato_vendas)} registros')


# ============================================================
# 7. TRATAR DIMENSÃO CLIENTE
# ============================================================

colunas_cliente = [
    'email',
    'nome',
    'data-nascimento',
    'cpf',
    'telefone-celular',
    'endereco',
    'bairro',
    'cidade',
    'estado',
    'cep',
    'data-criacao',
]

df_dim_cliente = df_clientes[colunas_cliente].copy()

# Converter datas
df_dim_cliente['data-nascimento'] = pd.to_datetime(
    df_dim_cliente['data-nascimento'],
    errors='coerce',
    dayfirst=True
)

df_dim_cliente['data-criacao'] = pd.to_datetime(
    df_dim_cliente['data-criacao'],
    errors='coerce',
    dayfirst=True
)

# Renomear colunas
df_dim_cliente = df_dim_cliente.rename(
    columns={
        'data-nascimento': 'data_nascimento',
        'telefone-celular': 'telefone_celular',
        'data-criacao': 'data_criacao',
    }
)


# ============================================================
# 8. PADRONIZAR CPFs NAS DUAS TABELAS
# ============================================================

df_dim_cliente['cpf'] = normalizar_cpf(
    df_dim_cliente['cpf']
)

df_fato_vendas['cpf_cliente'] = normalizar_cpf(
    df_fato_vendas['cpf_cliente']
)

# Remover cadastros sem CPF da dimensão
df_dim_cliente = df_dim_cliente.dropna(
    subset=['cpf']
)

# Remover CPFs duplicados
df_dim_cliente = df_dim_cliente.drop_duplicates(
    subset=['cpf'],
    keep='first'
).copy()

print(
    f'✅ Clientes originais: {len(df_dim_cliente)}'
)


# ============================================================
# 9. IDENTIFICAR CLIENTES AUSENTES
# ============================================================

cpfs_pedidos = set(
    df_fato_vendas['cpf_cliente'].dropna()
)

cpfs_clientes = set(
    df_dim_cliente['cpf'].dropna()
)

cpfs_ausentes = cpfs_pedidos - cpfs_clientes

print(
    f'🔎 CPFs presentes nos pedidos e ausentes '
    f'na dimensão: {len(cpfs_ausentes)}'
)


# ============================================================
# 10. ADICIONAR CLIENTES AUSENTES A PARTIR DOS PEDIDOS
# ============================================================

if cpfs_ausentes:

    # Selecionar vendas com CPFs ausentes
    pedidos_sem_cliente = (
        df_fato_vendas[
            df_fato_vendas['cpf_cliente'].isin(
                cpfs_ausentes
            )
        ]
        .sort_values('data_criacao')
        .drop_duplicates(
            subset=['cpf_cliente'],
            keep='last'
        )
        .copy()
    )

    # Aproveitar informações dos pedidos
    novos_clientes = pedidos_sem_cliente.rename(
        columns={
            'cpf_cliente': 'cpf',
            'cliente_email': 'email',
            'endereco_entrega_nome': 'nome',
            'endereco_entrega_telefone_celular': 'telefone_celular',
            'endereco_entrega_logradouro': 'endereco',
            'endereco_entrega_bairro': 'bairro',
            'endereco_entrega_cidade': 'cidade',
            'endereco_entrega_cep': 'cep',
        }
    ).copy()

    # Informações não disponíveis nos pedidos
    novos_clientes['data_nascimento'] = pd.NaT
    novos_clientes['estado'] = pd.NA

    # A data do pedido não é necessariamente
    # a data de cadastro do cliente
    novos_clientes['data_criacao'] = pd.NaT

    # Manter exatamente as colunas da dimensão
    novos_clientes = novos_clientes.reindex(
        columns=df_dim_cliente.columns
    )

    # Adicionar os clientes ausentes
    df_dim_cliente = pd.concat(
        [
            df_dim_cliente,
            novos_clientes
        ],
        ignore_index=True
    )

    print(
        f'✅ {len(novos_clientes)} clientes '
        f'adicionados a partir dos pedidos'
    )


# ============================================================
# 11. VALIDAÇÃO FINAL DE INTEGRIDADE REFERENCIAL
# ============================================================

# Verificar novamente os CPFs
cpfs_pedidos = set(
    df_fato_vendas['cpf_cliente'].dropna()
)

cpfs_clientes = set(
    df_dim_cliente['cpf'].dropna()
)

cpfs_invalidos = cpfs_pedidos - cpfs_clientes

if cpfs_invalidos:

    raise ValueError(
        f'❌ Existem {len(cpfs_invalidos)} '
        f'CPFs sem correspondência na dimensão: '
        f'{cpfs_invalidos}'
    )

# Conferir CPFs com quantidade incorreta de dígitos
cpf_cliente_invalido = (
    df_dim_cliente['cpf'].str.len() != 11
)

cpf_venda_invalido = (
    df_fato_vendas['cpf_cliente'].notna()
    & (df_fato_vendas['cpf_cliente'].str.len() != 11)
)

if cpf_cliente_invalido.any() or cpf_venda_invalido.any():

    raise ValueError(
        '❌ Foram encontrados CPFs com '
        'quantidade diferente de 11 dígitos.'
    )

# Conferir pedidos sem CPF
pedidos_sem_cpf = df_fato_vendas[
    df_fato_vendas['cpf_cliente'].isna()
]

if not pedidos_sem_cpf.empty:

    raise ValueError(
        '❌ Existem pedidos sem CPF. '
        f'Números dos pedidos: '
        f'{pedidos_sem_cpf["pedido_numero"].unique().tolist()[:20]}'
    )

print('✅ Integridade referencial dos clientes validada')


# ============================================================
# 12. SALVAR ARQUIVOS PROCESSADOS
# ============================================================

os.makedirs('data/processed', exist_ok=True)

df_dim_produto.to_csv(
    'data/processed/dim_produto.csv',
    index=False
)

df_dim_cliente.to_csv(
    'data/processed/dim_cliente.csv',
    index=False
)

df_fato_vendas.to_csv(
    'data/processed/fato_vendas.csv',
    index=False
)

print('\n✅ Arquivos salvos em data/processed/')

print('\n========== RESUMO DO ETL ==========')
print(f'Produtos: {len(df_dim_produto)}')
print(f'Clientes: {len(df_dim_cliente)}')
print(f'Itens de vendas: {len(df_fato_vendas)}')
print(f'CPFs sem correspondência: {len(cpfs_invalidos)}')
print('===================================')
