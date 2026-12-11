import type { ReactNode } from 'react';

/** Ícone "i" que mostra uma explicação ao passar o mouse ou tocar. `lado="fim"` abre para a esquerda. */
export function Info({ id, rotulo, lado, children }: { id: string; rotulo: string; lado?: 'fim'; children: ReactNode }) {
  return (
    <span className={`info${lado === 'fim' ? ' info-end' : ''}`}>
      <button type="button" className="info-btn" aria-label={rotulo} aria-describedby={id}>
        i
      </button>
      <span role="tooltip" id={id} className="info-tip">
        {children}
      </span>
    </span>
  );
}
