import { NextResponse, type NextRequest } from 'next/server';

/**
 * Senha simples para o painel (HTTP Basic). Defina DASHBOARD_PASSWORD
 * (e opcionalmente DASHBOARD_USER) no servidor; sem ela o painel fica aberto,
 * o que só faz sentido rodando localmente.
 */
export function proxy(request: NextRequest) {
  const senha = process.env.DASHBOARD_PASSWORD;
  if (!senha) return NextResponse.next();

  const usuario = process.env.DASHBOARD_USER ?? 'usenano';
  const auth = request.headers.get('authorization') ?? '';
  if (auth.startsWith('Basic ')) {
    const [u, ...resto] = atob(auth.slice(6)).split(':');
    if (u === usuario && resto.join(':') === senha) return NextResponse.next();
  }
  return new NextResponse('Acesso restrito', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Painel Usenano", charset="UTF-8"' },
  });
}

export const config = {
  // /api/sync fica de fora: é chamado pelo agendador do Supabase
  matcher: ['/((?!_next/static|_next/image|icon.svg|api/sync$).*)'],
};
