"""Pipeline completo: API da Loja Integrada -> staging -> transform.py -> banco.

Uso:
    python scripts/run_pipeline.py            # incremental (padrão)
    python scripts/run_pipeline.py --completo # busca todos os pedidos e clientes
    python scripts/run_pipeline.py --sem-carga  # só gera staging + processed
"""

import argparse
import os
import subprocess
import sys
import traceback
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[1]
ETL = ROOT / 'scripts' / 'etl'
sys.path.insert(0, str(ETL))

load_dotenv(ROOT / '.env')

from extract_api import extrair, garantir_tabelas  # noqa: E402


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--completo', action='store_true')
    parser.add_argument('--sem-carga', action='store_true')
    args = parser.parse_args()

    os.chdir(ROOT)  # transform.py e load_to_db.py usam caminhos relativos
    engine = create_engine(os.environ['DB_SUPABASE_CONN_STRING'], pool_pre_ping=True)
    garantir_tabelas(engine)

    with engine.begin() as conn:
        log_id = conn.execute(
            text("INSERT INTO li_sync_log (status) VALUES ('rodando') RETURNING id")
        ).scalar()

    try:
        stats = extrair(engine, completo=args.completo)
        subprocess.run([sys.executable, str(ETL / 'transform.py')], check=True)
        if not args.sem_carga:
            subprocess.run([sys.executable, str(ETL / 'load_to_db.py')], check=True)
        status, mensagem = ('ok' if not args.sem_carga else 'sem_carga'), None
    except Exception as e:  # registra a falha e propaga
        traceback.print_exc()
        stats, status, mensagem = {}, 'erro', str(e)[:2000]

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
