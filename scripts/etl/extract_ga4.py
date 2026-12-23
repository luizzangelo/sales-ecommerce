"""Busca os relatórios do Google Analytics 4 (aba Analytics do painel).

- ga4_diario: totais e etapas do funil, dia a dia.
- ga4_periodo: usuários de cada mês, trimestre, semestre e ano, e quantos chegaram
  a cada etapa da compra. Usuário único não se soma entre dias, então cada período
  vem pronto do Google.
- ga4_recorte_mensal: canais, origens, campanhas, páginas, páginas de entrada,
  cidades e peças, mês a mês.

Precisa de GA4_ACCESS_TOKEN, um token temporário só de leitura. No GitHub Actions
ele vem do login sem chave (Workload Identity Federation), então não há senha
guardada. GA4_PROPERTY_ID é opcional (padrão: propriedade da Usenanô).
"""

import os
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests
from sqlalchemy import text

PROPRIEDADE_PADRAO = '402582535'
INICIO_PADRAO = date(2023, 8, 1)
LINHAS_POR_PAGINA = 100_000
VALORES_POR_MES = 100  # os maiores de cada recorte em cada mês (peças entram todas)

# Evento do GA4 -> coluna de ga4_diario
EVENTOS = {
    'view_item': 'ver_produto',
    'add_to_cart': 'add_carrinho',
    'view_cart': 'ver_carrinho',
    'begin_checkout': 'checkout',
    'add_shipping_info': 'info_entrega',
    'add_payment_info': 'info_pagamento',
}

# Evento do GA4 -> coluna de ga4_periodo com quantas pessoas fizeram aquilo
PESSOAS = {
    'first_visit': 'novos',
    'view_item': 'pessoas_produto',
    'add_to_cart': 'pessoas_carrinho',
    'begin_checkout': 'pessoas_checkout',
    'purchase': 'pessoas_compra',
}

METRICAS_DIA = {
    'sessions': 'sessoes',
    'engagedSessions': 'engajadas',
    'activeUsers': 'usuarios',
    'newUsers': 'novos',
    'userEngagementDuration': 'segundos',
    'screenPageViews': 'visualizacoes',
    'ecommercePurchases': 'compras',
    'purchaseRevenue': 'receita',
}

COLUNAS_RECORTE = ('sessoes', 'engajadas', 'segundos', 'visualizacoes', 'usuarios', 'carrinhos', 'compras', 'receita')
_SESSAO = {
    'sessions': 'sessoes', 'engagedSessions': 'engajadas', 'userEngagementDuration': 'segundos',
    'addToCarts': 'carrinhos', 'ecommercePurchases': 'compras', 'purchaseRevenue': 'receita',
}
# recorte -> (dimensão, métricas, métrica que ordena)
RECORTES = {
    'canal': ('sessionDefaultChannelGroup', _SESSAO, 'sessions'),
    'origem': ('sessionSourceMedium', _SESSAO, 'sessions'),
    'campanha': ('sessionCampaignName', _SESSAO, 'sessions'),
    'entrada': ('landingPage', _SESSAO, 'sessions'),
    'cidade': ('city', {**_SESSAO, 'activeUsers': 'usuarios'}, 'activeUsers'),
    'pagina': (
        'pagePath',
        {'screenPageViews': 'visualizacoes', 'activeUsers': 'usuarios', 'userEngagementDuration': 'segundos'},
        'screenPageViews',
    ),
    'peca': (
        'itemName',
        {'itemsViewed': 'visualizacoes', 'itemsAddedToCart': 'carrinhos', 'itemsPurchased': 'compras', 'itemRevenue': 'receita'},
        'itemsViewed',
    ),
}


class GA4:
    def __init__(self, token, propriedade):
        self.url = f'https://analyticsdata.googleapis.com/v1beta/properties/{propriedade}:runReport'
        self.sessao = requests.Session()
        self.sessao.headers['Authorization'] = f'Bearer {token}'

    def _post(self, corpo):
        for tentativa in range(4):
            r = self.sessao.post(self.url, json=corpo, timeout=60)
            if r.status_code == 200:
                return r.json()
            if r.status_code not in (429, 500, 502, 503) or tentativa == 3:
                raise RuntimeError(f'GA4 API {r.status_code}: {r.text[:300]}')
            time.sleep(2 ** (tentativa + 1))

    def relatorio(self, dimensoes, metricas, intervalos, **extra):
        """Linhas como dicionários {nome da dimensão ou métrica: valor}."""
        linhas, inicio = [], 0
        while True:
            d = self._post({
                'dimensions': [{'name': n} for n in dimensoes],
                'metrics': [{'name': n} for n in metricas],
                'dateRanges': intervalos,
                'limit': LINHAS_POR_PAGINA,
                'offset': inicio,
                **extra,
            })
            dims = [h['name'] for h in d.get('dimensionHeaders', [])]
            mets = [h['name'] for h in d.get('metricHeaders', [])]
            pagina = d.get('rows', [])
            for linha in pagina:
                item = dict(zip(dims, (v.get('value', '') for v in linha.get('dimensionValues', []))))
                item.update(zip(mets, (float(v.get('value') or 0) for v in linha.get('metricValues', []))))
                linhas.append(item)
            inicio += len(pagina)
            if not pagina or inicio >= d.get('rowCount', 0):
                return linhas


def _intervalo(desde, ate, nome=None):
    r = {'startDate': desde.isoformat(), 'endDate': ate.isoformat()}
    return {**r, 'name': nome} if nome else r


def buscar_dias(api, desde, ate):
    intervalo = [_intervalo(desde, ate)]
    # Dia sem nenhum acesso não vem na resposta: entra zerado
    colunas = [*METRICAS_DIA.values(), *EVENTOS.values()]
    dias = {}
    d = desde
    while d <= ate:
        dias[d.isoformat()] = {'dia': d.isoformat(), **dict.fromkeys(colunas, 0)}
        d += timedelta(days=1)

    iso = lambda v: f'{v[:4]}-{v[4:6]}-{v[6:]}'  # noqa: E731
    for r in api.relatorio(['date'], list(METRICAS_DIA), intervalo):
        dias[iso(r['date'])].update({col: r[m] for m, col in METRICAS_DIA.items()})
    eventos = api.relatorio(
        ['date', 'eventName'], ['eventCount'], intervalo,
        dimensionFilter={'filter': {'fieldName': 'eventName', 'inListFilter': {'values': list(EVENTOS)}}},
    )
    for r in eventos:
        dias[iso(r['date'])][EVENTOS[r['eventName']]] = r['eventCount']
    return list(dias.values())


def periodos(desde, hoje):
    """Todos os meses, trimestres, semestres e anos que terminam em `desde` ou
    depois. A chave é a mesma do seletor do painel (web/lib/periodo.ts)."""
    lista = {}
    ano, mes = desde.year, desde.month
    while (ano, mes) <= (hoje.year, hoje.month):
        for n, sigla in ((1, None), (3, 'T'), (6, 'S'), (12, '')):
            m0 = (mes - 1) // n * n + 1
            fim = date(ano + (m0 + n - 1) // 12, (m0 + n - 1) % 12 + 1, 1) - timedelta(days=1)
            chave = f'{ano}-{mes:02d}' if sigla is None else f'{ano}-{sigla}{(m0 - 1) // n + 1}' if sigla else str(ano)
            lista[chave] = (date(ano, m0, 1), min(fim, hoje))
        ano, mes = (ano + 1, 1) if mes == 12 else (ano, mes + 1)
    return lista


def buscar_periodos(api, desde, hoje):
    itens = list(periodos(desde, hoje).items())
    linhas = {c: {'chave': c, 'usuarios': 0, **dict.fromkeys(PESSOAS.values(), 0)} for c, _ in itens}
    for i in range(0, len(itens), 4):  # a API aceita 4 intervalos por consulta
        lote = [_intervalo(a, b, f'p{c}') for c, (a, b) in itens[i:i + 4]]
        # Com 2 ou mais intervalos o Google acrescenta a coluna dateRange sozinho;
        # com um só, ela não vem (e pedi-la dá erro)
        chave = lambda r: r.get('dateRange', lote[0]['name'])[1:]  # noqa: B023, E731
        for r in api.relatorio([], ['totalUsers'], lote):
            linhas[chave(r)]['usuarios'] = r['totalUsers']
        eventos = api.relatorio(
            ['eventName'], ['totalUsers'], lote,
            dimensionFilter={'filter': {'fieldName': 'eventName', 'inListFilter': {'values': list(PESSOAS)}}},
        )
        for r in eventos:
            linhas[chave(r)][PESSOAS[r['eventName']]] = r['totalUsers']
    return list(linhas.values())


def buscar_recortes(api, desde, ate):
    linhas = []
    for recorte, (dimensao, metricas, principal) in RECORTES.items():
        por_mes = {}
        for r in api.relatorio(['yearMonth', dimensao], list(metricas), [_intervalo(desde, ate)]):
            por_mes.setdefault(r['yearMonth'], []).append(r)
        for ym, itens in por_mes.items():
            itens.sort(key=lambda r: r[principal], reverse=True)
            # Quem vendeu entra mesmo fora dos maiores, para a receita não sumir
            mantidos = [r for i, r in enumerate(itens) if recorte == 'peca' or i < VALORES_POR_MES or r.get('ecommercePurchases') or r.get('itemsPurchased')]
            for r in mantidos:
                linhas.append({
                    'mes': f'{ym[:4]}-{ym[4:]}', 'recorte': recorte, 'valor': r[dimensao][:500] or '(not set)',
                    **dict.fromkeys(COLUNAS_RECORTE, 0),
                    **{col: r[m] for m, col in metricas.items()},
                })
    return linhas


def _upsert(conn, tabela, chaves, linhas):
    """Grava só as linhas que mudaram."""
    if not linhas:
        return
    cols = [c for c in linhas[0] if c not in chaves]
    marcador = lambda c: 'CAST(:dia AS date)' if c == 'dia' else f':{c}'  # noqa: E731
    conn.execute(
        text(
            f"""
            INSERT INTO {tabela} ({', '.join([*chaves, *cols])}, atualizado_em)
            VALUES ({', '.join(marcador(c) for c in [*chaves, *cols])}, now())
            ON CONFLICT ({', '.join(chaves)}) DO UPDATE
               SET {', '.join(f'{c} = EXCLUDED.{c}' for c in cols)}, atualizado_em = now()
             WHERE ({', '.join(f'{tabela}.{c}' for c in cols)})
                   IS DISTINCT FROM ({', '.join(f'EXCLUDED.{c}' for c in cols)})
            """
        ),
        linhas,
    )


def gravar(engine, dias, por_periodo, recortes, desde):
    with engine.begin() as conn:
        _upsert(conn, 'ga4_diario', ['dia'], dias)
        _upsert(conn, 'ga4_periodo', ['chave'], por_periodo)
        # Valores que saíram da lista dos maiores nos meses relidos
        atuais = {(r['mes'], r['recorte'], r['valor']) for r in recortes}
        antigos = conn.execute(
            text('SELECT mes, recorte, valor FROM ga4_recorte_mensal WHERE mes >= :m'), {'m': f'{desde:%Y-%m}'},
        ).all()
        sobras = [{'m': m, 'r': r, 'v': v} for m, r, v in antigos if (m, r, v) not in atuais]
        if sobras:
            conn.execute(
                text('DELETE FROM ga4_recorte_mensal WHERE mes = :m AND recorte = :r AND valor = :v'), sobras,
            )
        _upsert(conn, 'ga4_recorte_mensal', ['mes', 'recorte', 'valor'], recortes)


def sincronizar_ga4(engine, completo=False):
    token = (os.getenv('GA4_ACCESS_TOKEN') or '').strip()
    if not token:
        print('ℹ️  GA4_ACCESS_TOKEN não definido: Google Analytics não foi atualizado')
        return 0
    api = GA4(token, (os.getenv('GA4_PROPERTY_ID') or PROPRIEDADE_PADRAO).strip())
    hoje = datetime.now(ZoneInfo('America/Sao_Paulo')).date()
    with engine.connect() as conn:
        vazia = conn.execute(text('SELECT NOT EXISTS (SELECT 1 FROM ga4_diario)')).scalar()
    # O GA4 ainda ajusta os números por alguns dias: relê o mês passado e o atual
    desde = INICIO_PADRAO if completo or vazia else (hoje.replace(day=1) - timedelta(days=1)).replace(day=1)
    dias = buscar_dias(api, desde, hoje)
    por_periodo = buscar_periodos(api, desde, hoje)
    recortes = buscar_recortes(api, desde, hoje)
    gravar(engine, dias, por_periodo, recortes, desde)
    print(f'✅ Google Analytics: {len(dias)} dias, {len(por_periodo)} períodos e {len(recortes)} linhas de detalhe')
    return len(dias)
