// GET /api/health
//
// Minimal liveness probe for the Cloudflare Pages Functions project.
// Deliberately does not touch Supabase or any other service — it only
// confirms the Functions runtime itself is deployed and responding.
//
// Env is declared here (not imported) so this file has zero dependency on
// any shared lib yet. SUPABASE_* are listed for documentation/typing only;
// nothing in this handler reads them.
interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export const onRequestGet: PagesFunction<Env> = async () => {
  return new Response(JSON.stringify({ data: { ok: true } }), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
};
