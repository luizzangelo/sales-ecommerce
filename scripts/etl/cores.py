"""Nomes de cor que a loja usa, para a tabela de estoque do painel.

A grade de cores da Loja Integrada usa nomes de uma paleta automática em inglês
("Jordy Blue", "Cupid"). O SKU de cada variação costuma trazer o nome que a loja
usa ("azul-bb", "rosa"). Regra: usa o nome do SKU quando ele é uma cor conhecida;
se não for, traduz o nome da grade.
"""

import re
import unicodedata

TAMANHOS = {'u', 'pp', 'p', 'm', 'g', 'gg', 'xg', 'eg', 'xgg', 'g1', 'g2', 'g3'}

# Nome que aparece no SKU → como mostrar
CORES_SKU = {
    'amarelo': 'Amarelo',
    'amarelo-bb': 'Amarelo bebê',
    'amarelobb': 'Amarelo bebê',
    'amarelo-claro': 'Amarelo claro',
    'amarelo-manteiga': 'Amarelo manteiga',
    'azul': 'Azul',
    'azul-bb': 'Azul bebê',
    'azulbb': 'Azul bebê',
    'azul-claro': 'Azul claro',
    'azul-escuro': 'Azul escuro',
    'azul-marinho': 'Azul marinho',
    'bege': 'Bege',
    'branco': 'Branco',
    'caramelo': 'Caramelo',
    'caramelo-escuro': 'Caramelo escuro',
    'cinza': 'Cinza',
    'dourado': 'Dourado',
    'jeans': 'Jeans',
    'jeans-escuro': 'Jeans escuro',
    'escuro-jeans': 'Jeans escuro',
    'laranja': 'Laranja',
    'lilas': 'Lilás',
    'marfim': 'Marfim',
    'marfim-com-azul': 'Marfim com azul',
    'marfim-rosa': 'Marfim com rosa',
    'marrom': 'Marrom',
    'nude': 'Nude',
    'nude-claro': 'Nude claro',
    'nude-escuro': 'Nude escuro',
    'off-white': 'Off-white',
    'prata': 'Prata',
    'preto': 'Preto',
    'rosa': 'Rosa',
    'rosa-bb': 'Rosa bebê',
    'rosabb': 'Rosa bebê',
    'rosa-claro': 'Rosa claro',
    'rosa-escuro': 'Rosa escuro',
    'roxo': 'Roxo',
    'salmao': 'Salmão',
    'terracota': 'Terracota',
    'verde': 'Verde',
    'verde-claro': 'Verde claro',
    'verde-escuro': 'Verde escuro',
    'verde-musgo': 'Verde musgo',
    'vermelho': 'Vermelho',
    'vinho': 'Vinho',
    'vinho-escuro': 'Vinho escuro',
}

# Nome da paleta da Loja Integrada → cor conhecida mais próxima
CORES_GRADE = {
    'amulet': 'Verde',
    'beryl green': 'Verde claro',
    'blue': 'Azul',
    'boulder': 'Cinza',
    'branco': 'Branco',
    'bright red': 'Vermelho',
    'brown': 'Marrom',
    'calico': 'Nude claro',
    'catalina blue': 'Azul marinho',
    'celadon': 'Verde claro',
    'cupid': 'Rosa bebê',
    'donkey brown': 'Nude escuro',
    'drover': 'Amarelo claro',
    'endeavour': 'Azul royal',
    'espresso': 'Marrom escuro',
    'golden glow': 'Amarelo',
    'half and half': 'Marfim',
    'horizon': 'Azul claro',
    'ivory': 'Marfim',
    'jordy blue': 'Azul bebê',
    'kashmir blue': 'Jeans escuro',
    'khaki': 'Cáqui',
    'lemon chiffon': 'Amarelo claro',
    'madang': 'Verde claro',
    'milano red': 'Vermelho',
    'mine shaft': 'Cinza escuro',
    'morocco brown': 'Marrom',
    'moss green': 'Verde musgo',
    'muddy waters': 'Caramelo',
    'mule fawn': 'Caramelo',
    'navy blue': 'Azul marinho',
    'old brick': 'Vinho',
    'padua': 'Verde claro',
    'pale prim': 'Amarelo claro',
    'pale rose': 'Rosa claro',
    'paris daisy': 'Amarelo',
    'pearl bush': 'Bege',
    'picasso': 'Amarelo claro',
    'pink': 'Rosa',
    'pink lace': 'Rosa bebê',
    'portafino': 'Amarelo claro',
    'powder blue': 'Azul bebê',
    'preto': 'Preto',
    'raw sienna': 'Caramelo escuro',
    'red berry': 'Vinho',
    'red oxide': 'Vinho escuro',
    'redwood': 'Terracota',
    'regent st blue': 'Azul claro',
    'rosa': 'Rosa',
    'salmao': 'Salmão',
    'san felix': 'Verde escuro',
    'shalimar': 'Amarelo claro',
    'sidecar': 'Nude',
    'silver chalice': 'Cinza',
    'sweet corn': 'Amarelo manteiga',
    'tea green': 'Verde claro',
    'texas': 'Amarelo',
    'thunderbird': 'Vermelho',
    'torea bay': 'Azul escuro',
    'vermelho': 'Vermelho',
    'waikawa gray': 'Jeans',
    'witch haze': 'Amarelo claro',
    'zuccini': 'Verde escuro',
}


def _sem_acento(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


def eh_tamanho(valor):
    v = (valor or '').strip().lower()
    return v in TAMANHOS or v.isdigit()


def _juntar(nomes):
    """['Azul', 'Azul'] → 'Azul' · ['Branco', 'Preto'] → 'Branco com preto'."""
    unicos = []
    for n in nomes:
        if n and n not in unicos:
            unicos.append(n)
    if not unicos:
        return None
    return unicos[0] + ''.join(f' com {n.lower()}' for n in unicos[1:])


def cor_da_grade(nome):
    """'Jordy Blue/Jordy Blue' → 'Azul bebê' · 'Ivory/Rosa' → 'Marfim com rosa'."""
    partes = [p.strip() for p in re.split(r'[/]', nome or '') if p.strip()]
    traduzidas = [CORES_GRADE.get(_sem_acento(p).lower(), p.strip().capitalize()) for p in partes]
    return _juntar(traduzidas)


def cor_do_sku(sku, sku_pai):
    """Parte de cor do SKU da variação, se for uma cor conhecida.
    '2RN6ND7HA-azul-bb-u' → 'Azul bebê' · 'X-brown-brown-m' → None."""
    s = re.sub(r'^(DUPLICADO-)+', '', sku or '')
    if sku_pai and s.startswith(f'{sku_pai}-'):
        s = s[len(sku_pai) + 1:]
    else:
        s = re.sub(r'^[A-Z0-9]{9}-', '', s)
    tokens = [t for t in _sem_acento(s).lower().split('-') if t]
    if tokens and eh_tamanho(tokens[-1]):
        tokens = tokens[:-1]
    if not tokens:
        return None
    texto = '-'.join(tokens)
    if texto in CORES_SKU:
        return CORES_SKU[texto]
    # Cor repetida ("preto-preto") ou duas cores ("branco-preto")
    for corte in range(1, len(tokens)):
        a, b = '-'.join(tokens[:corte]), '-'.join(tokens[corte:])
        if a in CORES_SKU and b in CORES_SKU:
            return _juntar([CORES_SKU[a], CORES_SKU[b]])
    return None


def nomes_das_variacoes(variacoes, sku_pai):
    """Rótulo de cada variação de uma peça: 'Azul bebê · U'.

    `variacoes` é uma lista de (nomes da grade, sku). Se duas variações da mesma
    peça e do mesmo tamanho ficarem com a mesma cor pelo SKU, usa a tradução
    da grade nelas para não ficarem iguais.
    """
    base = []
    for nomes, sku in variacoes:
        cores = [n for n in nomes if not eh_tamanho(n)]
        tamanhos = [n for n in nomes if eh_tamanho(n)]
        grade = cor_da_grade(cores[0]) if cores else None
        base.append({'bruta': cores[0] if cores else None, 'sku': cor_do_sku(sku, sku_pai),
                     'grade': grade, 'tam': ' · '.join(tamanhos)})

    # A mesma cor da grade fica com um nome só na peça: o mais comum nos SKUs
    votos = {}
    for b in base:
        if b['bruta'] and b['sku']:
            votos.setdefault(b['bruta'], []).append(b['sku'])
    for b in base:
        lista = votos.get(b['bruta'])
        if lista:
            b['sku'] = max(lista, key=lambda n: (lista.count(n), -lista.index(n)))

    contagem = {}
    for b in base:
        chave = ((b['sku'] or b['grade']), b['tam'])
        contagem[chave] = contagem.get(chave, 0) + 1

    rotulos = []
    for b in base:
        cor = b['sku'] or b['grade']
        if b['sku'] and contagem[(cor, b['tam'])] > 1 and b['grade']:
            cor = b['grade']
        rotulos.append(' · '.join(x for x in (cor, b['tam']) if x) or None)
    return rotulos
