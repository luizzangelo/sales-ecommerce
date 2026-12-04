"""Pipeline completo: API da Loja Integrada -> staging -> transform.py -> banco.

Uso:
    python scripts/run_pipeline.py            # incremental (padrão)
    python scripts/run_pipeline.py --completo # busca todos os pedidos e clientes
    python scripts/run_pipeline.py --sem-carga  # só gera staging + processed
"""

import argparse
import os
import re
import subprocess
import sys
import traceback
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, make_url, text

ROOT = Path(__file__).resolve().parents[1]
ETL = ROOT / 'scripts' / 'etl'
sys.path.insert(0, str(ETL))

load_dotenv(ROOT / '.env')

from extract_api import PG_CONNECT_ARGS, extrair, garantir_tabelas  # noqa: E402
from extract_meta import sincronizar_meta  # noqa: E402

# Os logs do GitHub Actions podem ser públicos: mascara CPFs (11 dígitos),
# e-mails e telefones que as mensagens de erro do transform.py listam.
_SENSIVEL = re.compile(r'\b\d{10,11}\b|[\w.+-]+@[\w-]+\.[\w.]+')


def rodar(script):
    r = subprocess.run(
        [sys.executable, str(ETL / script)],
        capture_output=True, text=True,
    )
    for saida in (r.stdout, r.stderr):
        if saida:
            print(_SENSIVEL.sub('***', saida), end='')
    if r.returncode:
        raise RuntimeError(f'{script} terminou com erro (código {r.returncode})')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--completo', action='store_true')
    parser.add_argument('--sem-carga', action='store_true')
    args = parser.parse_args()

    os.chdir(ROOT)  # transform.py e load_to_db.py usam caminhos relativos
    url = os.environ.get('DB_SUPABASE_CONN_STRING', '').strip()
    host = make_url(url).host if url else None
    if not host or host in ('localhost', '127.0.0.1', '::1'):
        sys.exit(
            '❌ DB_SUPABASE_CONN_STRING está vazio ou aponta para um banco local '
            f'(host: {host or "nenhum"}). Use a URL do Supabase '
            '(…@aws-1-us-east-2.pooler.supabase.com:6543/postgres).'
        )
    engine = create_engine(
        url, pool_pre_ping=True, hide_parameters=True,
        connect_args=PG_CONNECT_ARGS,
    )
    garantir_tabelas(engine)

    with engine.begin() as conn:
        # Execuções que morreram sem registrar o fim (processo encerrado, timeout)
        conn.execute(text(
            "UPDATE li_sync_log SET status = 'interrompido', fim = now() "
            "WHERE status = 'rodando' AND inicio < now() - interval '2 hours'"
        ))
        log_id = conn.execute(
            text("INSERT INTO li_sync_log (status) VALUES ('rodando') RETURNING id")
        ).scalar()

    try:
        stats = extrair(engine, completo=args.completo)
        try:
            sincronizar_meta(engine, completo=args.completo)
        except Exception as e:  # a falha da Meta não impede a carga da loja
            print(f'⚠️  Meta Ads não atualizado: {e}')
        rodar('transform.py')
        if not args.sem_carga:
            rodar('load_to_db.py')
        status, mensagem = ('ok' if not args.sem_carga else 'sem_carga'), None
    except Exception as e:  # registra a falha e propaga
        print(_SENSIVEL.sub('***', traceback.format_exc()))
        stats, status, mensagem = {}, 'erro', _SENSIVEL.sub('***', str(e))[:2000]

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                UPDATE li_sync_log
                   SET fim = now(), status = :status, mensagem = :mensagem,
                       pedidos_atualizados = :p, clientes_atualizados = :c,
                       requisicoes = :r
                 WHERE id = :id
                """
            ),
            {
                'status': status,
                'mensagem': mensagem,
                'p': stats.get('pedidos_atualizados'),
                'c': stats.get('clientes_atualizados'),
                'r': stats.get('requisicoes'),
                'id': log_id,
            },
        )

    if status == 'erro':
        sys.exit(1)
    print(f'\n🏁 Pipeline finalizado ({status})')


if __name__ == '__main__':
    main()
