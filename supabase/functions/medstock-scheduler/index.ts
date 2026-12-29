import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

Deno.serve((_req: Request) => new Response(JSON.stringify({
  error: "The MedStock organisation workspace, cloud inventory sync and team alert worker are disabled in this local-only app."
}), { status: 410, headers }));
