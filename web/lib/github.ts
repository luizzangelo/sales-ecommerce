import 'server-only';

const REPO = process.env.GITHUB_REPO ?? 'luizzangelo/sales-ecommerce';
const WORKFLOW = process.env.GITHUB_WORKFLOW ?? 'sync-loja.yml';

/** Dispara o workflow do GitHub que busca os dados novos na Loja Integrada. */
export async function dispararWorkflow(): Promise<{ ok: boolean; status: number | null }> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return { ok: false, status: null };
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref: 'main' }),
    cache: 'no-store',
  });
  return { ok: res.ok, status: res.status };
}
