"""Busca o investimento e as compras da conta de anúncios da Meta, mês a mês
(meta_ads_mensal, aba Financeiro & Marketing) e dia a dia (meta_ads_diario,
gráfico "Vendas por dia" da aba Vendas).

Precisa de META_ACCESS_TOKEN (token de usuário do sistema com ads_read).
META_AD_ACCOUNT_ID é opcional (padrão: conta da Usenanô).
"""

import json
import os
from datetime import date

import requests
from sqlalchemy import text

CONTA_PADRAO = '717744650115136'
VERSAO = os.getenv('META_API_VERSION', 'v23.0')

# Mesmo critério do Gerenciador de Anúncios ("Compras" = omni_purchase)
TIPOS_COMPRA = ('omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase')


def _acao(lista, tipos):
    valores = {a.get('action_type'): a.get('value') for a in (lista or [])}
    for t in tipos:
        if valores.get(t) not in (None, ''):
            return float(valores[t])
    return None


def _inicio_meses_atras(n):
    hoje = date.today()
    total = hoje.year * 12 + hoje.month - 1 - n
    return date(total // 12, total % 12 + 1, 1)


def buscar_meses(token, conta, desde, ate, incremento='monthly'):
    url = f'https://graph.facebook.com/{VERSAO}/act_{conta}/insights'
    params = {
        'level': 'account',
        'time_increment': incremento,
        'time_range': json.dumps({'since': desde.isoformat(), 'until': ate.isoformat()}),
        'fields': 'spend,impressions,actions,action_values',
        'limit': 100,
        'access_token': token,
    }
    linhas = []
    while url:
        r = requests.get(url, params=params, timeout=60)
        if r.status_code != 200:
            # Não mostra o token: a resposta de erro da Meta não o inclui
            raise RuntimeError(f'Meta API {r.status_code}: {r.text[:300]}')
        dados = r.json()
        for d in dados.get('data', []):
            compras = _acao(d.get('actions'), TIPOS_COMPRA)
            linhas.append({
                'mes': d['date_start'][:7],
                'dia': d['date_start'],
                'gasto': float(d.get('spend') or 0),
                'compras': int(compras) if compras is not None else None,
                'valor': _acao(d.get('action_values'), TIPOS_COMPRA),
                'impressoes': int(d.get('impressions') or 0),
                'cliques': int(_acao(d.get('actions'), ('link_click',)) or 0),
            })
        url = (dados.get('paging') or {}).get('next')
        params = None  # o link "next" já traz todos os parâmetros
    return linhas


def gravar(engine, linhas):
    if not linhas:
        return 0
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO meta_ads_mensal (mes, gasto, compras, valor_compras, impressoes, cliques, atualizado_em)
                VALUES (:mes, :gasto, :compras, :valor, :impressoes, :cliques, now())
                ON CONFLICT (mes) DO UPDATE
                   SET gasto = EXCLUDED.gasto, compras = EXCLUDED.compras,
                       valor_compras = EXCLUDED.valor_compras, impressoes = EXCLUDED.impressoes,
                       cliques = EXCLUDED.cliques, atualizado_em = now()
                 WHERE (meta_ads_mensal.gasto, meta_ads_mensal.compras, meta_ads_mensal.valor_compras,
                        meta_ads_mensal.impressoes, meta_ads_mensal.cliques)
                       IS DISTINCT FROM (EXCLUDED.gasto, EXCLUDED.compras, EXCLUDED.valor_compras,
                                         EXCLUDED.impressoes, EXCLUDED.cliques)
                """
            ),
            linhas,
        )
    return len(linhas)


def gravar_dias(engine, linhas):
    if not linhas:
        return 0
    with engine.begin() as conn:
        conn.execute(
            text(
                """
                INSERT INTO meta_ads_diario (dia, gasto, compras, valor_compras, atualizado_em)
                VALUES (CAST(:dia AS date), :gasto, :compras, :valor, now())
                ON CONFLICT (dia) DO UPDATE
                   SET gasto = EXCLUDED.gasto, compras = EXCLUDED.compras,
                       valor_compras = EXCLUDED.valor_compras, atualizado_em = now()
                 WHERE (meta_ads_diario.gasto, meta_ads_diario.compras, meta_ads_diario.valor_compras)
                       IS DISTINCT FROM (EXCLUDED.gasto, EXCLUDED.compras, EXCLUDED.valor_compras)
                """
            ),
            linhas,
        )
    return len(linhas)


def _tabela_diaria_vazia(engine):
    with engine.connect() as conn:
        return conn.execute(text('SELECT NOT EXISTS (SELECT 1 FROM meta_ads_diario)')).scalar()


def sincronizar_meta(engine, completo=False):
    token = (os.getenv('META_ACCESS_TOKEN') or '').strip()
    if not token:
        print('ℹ️  META_ACCESS_TOKEN não definido: investimento da Meta não foi atualizado')
        return 0
    conta = (os.getenv('META_AD_ACCOUNT_ID') or CONTA_PADRAO).strip().removeprefix('act_')
    # A Meta guarda até 37 meses; no modo normal, relê o mês passado e o atual
    desde = _inicio_meses_atras(36 if completo else 1)
    linhas = buscar_meses(token, conta, desde, date.today())
    n = gravar(engine, linhas)
    print(f'✅ Meta Ads: {n} meses atualizados')

    # Dia a dia: relê do início do mês passado (a Meta ainda ajusta as compras
    # atribuídas por alguns dias); na primeira vez, busca todo o histórico
    desde_dia = _inicio_meses_atras(36 if completo or _tabela_diaria_vazia(engine) else 1)
    dias = buscar_meses(token, conta, desde_dia, date.today(), incremento='1')
    print(f'✅ Meta Ads: {gravar_dias(engine, dias)} dias atualizados')
    return n
