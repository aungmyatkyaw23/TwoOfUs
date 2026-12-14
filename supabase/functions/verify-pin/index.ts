import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("APP_ORIGIN");
const responseHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": allowedOrigin || origin || "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
});

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}

async function saltedAttemptKey(request: Request) {
  const salt = Deno.env.get("PIN_RATE_LIMIT_SALT");
  if (!salt) throw new Error("PIN_RATE_LIMIT_SALT is not configured");
  const address = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "unknown-client";
  const bytes = new TextEncoder().encode(`${salt}:${address}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (part) => part.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders(origin) });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (allowedOrigin && origin && origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403, origin);

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > 1024) return json({ error: "Invalid request" }, 413, origin);
  let body: { pin?: unknown };
  try { body = JSON.parse(rawBody) as { pin?: unknown }; }
  catch { return json({ error: "Invalid request" }, 400, origin); }
  if (typeof body.pin !== "string" || !/^\d{4,6}$/.test(body.pin)) return json({ error: "Enter a 4–6 digit PIN." }, 400, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "Authentication is not configured." }, 503, origin);

  let player: "him" | "her" | null;
  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin.rpc("verify_pair_pin", {
      p_pin: body.pin,
      p_attempt_key: await saltedAttemptKey(request),
    });
    if (error) return json({ error: "Authentication is temporarily unavailable." }, 503, origin);
    player = data === "him" || data === "her" ? data : null;
  } catch {
    return json({ error: "Authentication is temporarily unavailable." }, 503, origin);
  }
  if (!player) return json({ error: "That PIN didn’t match. Try again." }, 401, origin);

  const prefix = player === "him" ? "HIM" : "HER";
  const email = Deno.env.get(`${prefix}_AUTH_EMAIL`);
  const password = Deno.env.get(`${prefix}_AUTH_PASSWORD`);
  if (!email || !password) return json({ error: "Authentication is not configured." }, 503, origin);

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.signInWithPassword({ email, password });
  if (authError) {
    console.error("INTERNAL AUTH LOGIN FAILED:", authError.message);
    console.error("AUTH STATUS:", authError.status);
  }
  if (authError || !authData.session) return json({ error: "Couldn’t open your private session. Please try again." }, 503, origin);

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authPlayer, error: mappingError } = await admin.rpc("get_pair_member_role", { p_user_id: authData.user.id });
  if (mappingError || authPlayer !== player) return json({ error: "This PIN isn’t set up yet. Please try again later." }, 503, origin);

  // Return only session tokens. The internal Auth email/user record stays server-side.
  return json({
    player,
    session: {
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token,
    },
  }, 200, origin);
});
