"""Cliente mínimo da API da Loja Integrada (https://api.awsli.com.br/v1).

Respeita o limite de 100 requisições/minuto por loja e tenta de novo
quando a API responde 429 ou 5xx.
"""

import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

BASE_URL = 'https://api.awsli.com.br/v1'


class LojaIntegradaAPI:
    def __init__(self, min_interval=0.65, timeout=60):
        chave_api = (os.getenv('LI_CHAVE_API') or '').strip()
        chave_aplicacao = (os.getenv('LI_CHAVE_APLICACAO') or '').strip()
        token = (os.getenv('LI_TOKEN_PERSONAL') or '').strip()

        # Duas formas de autenticar. Credenciais de integrador podem ter
        # restrição de IP; se falharem, cai para o Personal Token.
        self._auths = []
        if chave_api and chave_aplicacao:
            self._auths.append(f'chave_api {chave_api} aplicacao {chave_aplicacao}')
        if token:
            self._auths.append(f'Basic {token}')
        if not self._auths:
            raise RuntimeError(
                'Defina LI_CHAVE_API + LI_CHAVE_APLICACAO ou LI_TOKEN_PERSONAL.'
            )

        self.min_interval = min_interval
        self.timeout = timeout
        self.session = requests.Session()
        self.session.headers['Content-Type'] = 'application/json'
        self._last = 0.0
        self._lock = threading.Lock()
        self.requests_made = 0

    def _throttle(self):
        # Reserva um horário de saída para cada requisição, mesmo entre threads,
        # garantindo no máximo 1 requisição a cada `min_interval` segundos.
        with self._lock:
            agora = time.monotonic()
            saida = max(agora, self._last + self.min_interval)
            self._last = saida
        if saida > agora:
            time.sleep(saida - agora)

    def get(self, path, **params):
        url = f'{BASE_URL}{path}'
        for tentativa in range(8):
            self._throttle()
            auth = self._auths[0]
            try:
                r = self.session.get(
                    url, params=params, timeout=self.timeout,
                    headers={'Authorization': auth},
                )
            except requests.RequestException:
                time.sleep(2 ** min(tentativa, 5))
                continue
            self.requests_made += 1

            if r.status_code in (401, 403) and len(self._auths) > 1:
                with self._lock:
                    if self._auths and self._auths[0] == auth and len(self._auths) > 1:
                        print('⚠️  Autenticação recusada; tentando o Personal Token')
                        self._auths.pop(0)
                continue
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(min(60, 5 * (tentativa + 1)))
                continue
            r.raise_for_status()
            return r.json()
        raise RuntimeError(f'Falha repetida ao consultar {path}')

    def get_many(self, paths, workers=4):
        """Busca vários recursos em paralelo (respeitando o limite), na ordem dada."""
        with ThreadPoolExecutor(max_workers=workers) as pool:
            yield from pool.map(self.get, paths)

    def paginate(self, path, limit=50, parallel=True, **params):
        """Percorre todas as páginas de um endpoint de listagem.

        Com parallel=True, lê a 1ª página para saber o total e busca as demais
        em paralelo. Use parallel=False quando a ordem importa e a leitura pode
        parar no meio (ex.: clientes por data de modificação).
        """
        primeira = self.get(path, limit=limit, offset=0, **params)
        objetos = primeira.get('objects', [])
        yield from objetos
        total = primeira.get('meta', {}).get('total_count') or 0
        if not objetos or not primeira.get('meta', {}).get('next'):
            return

        if parallel:
            offsets = list(range(len(objetos), total, limit))
            pedidos = [(path, dict(params, limit=limit, offset=o)) for o in offsets]
            with ThreadPoolExecutor(max_workers=4) as pool:
                for data in pool.map(lambda a: self.get(a[0], **a[1]), pedidos):
                    yield from data.get('objects', [])
            return

        offset = len(objetos)
        while offset < total:
            data = self.get(path, limit=limit, offset=offset, **params)
            objetos = data.get('objects', [])
            yield from objetos
            offset += len(objetos)
            if not objetos or not data.get('meta', {}).get('next'):
                break


def id_from_uri(uri):
    """'/api/v1/produto/123?x=1' -> 123"""
    if not uri:
        return None
    return int(str(uri).split('?')[0].rstrip('/').split('/')[-1])
