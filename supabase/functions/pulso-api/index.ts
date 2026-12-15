import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "jose";

const CLERK_ISSUER = "https://giving-corgi-4819.clerk.accounts.dev";
const JWKS = createRemoteJWKSet(new URL(`${CLERK_ISSUER}/.well-known/jwks.json`));

const ALLOWED_GENDERS = new Set(["male", "female", "non_binary", "prefer_not_to_say"]);
const ALLOWED_LANGUAGES = new Set(["en", "hi", "es", "fr", "de", "ar"]);
const ALLOWED_MODES = new Set(["fingertip", "face"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function resolveAllowedOrigin(origin: string | null): string {
  if (!origin) return "https://pulso-monitor.netlify.app";
  if (
    origin === "https://pulso-monitor.netlify.app" ||
    /^https:\/\/[a-z0-9-]+--pulso-monitor\.netlify\.app$/i.test(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return origin;
  }
  return "https://pulso-monitor.netlify.app";
}

function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": resolveAllowedOrigin(origin),
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

async function authenticateRequest(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: CLERK_ISSUER,
      clockTolerance: 30,
    });
    return typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

function toBoundedNumber(val: unknown, min: number, max: number): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  const url = new URL(req.url);
  const route = url.pathname.replace(/^(\/functions\/v1)?\/pulso-api/, "") || "/";

  if (req.method === "GET" && route === "/health") {
    return json({ ok: true, service: "pulso-api" }, 200, origin);
  }

  const userId = await authenticateRequest(req);
  if (!userId) {
    return json({ error: "Unauthorized" }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Server configuration error" }, 500, origin);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    if (req.method === "GET" && route === "/me") {
      const { data, error } = await supabase
        .from("user_profiles")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ profile: data ?? null }, 200, origin);
    }

    if (req.method === "PUT" && route === "/profile") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }

      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const age = typeof body.age === "number" ? Math.round(body.age) : NaN;
      const gender = typeof body.gender === "string" ? body.gender : "";
      const language = typeof body.preferred_language === "string" ? body.preferred_language : "en";
      const email = typeof body.email === "string" ? body.email.trim().slice(0, 255) : null;
      const acceptedTerms = body.accepted_terms === true;

      if (fullName.length < 1 || fullName.length > 100) {
        return json({ error: "Full name must be 1 to 100 characters" }, 400, origin);
      }
      if (!Number.isInteger(age) || age < 5 || age > 120) {
        return json({ error: "Age must be between 5 and 120" }, 400, origin);
      }
      if (!ALLOWED_GENDERS.has(gender)) {
        return json({ error: "Invalid gender value" }, 400, origin);
      }
      if (!ALLOWED_LANGUAGES.has(language)) {
        return json({ error: "Invalid language value" }, 400, origin);
      }

      const { data: existing } = await supabase
        .from("user_profiles")
        .select("accepted_terms_at")
        .eq("user_id", userId)
        .maybeSingle();

      if (!existing && !acceptedTerms) {
        return json({ error: "You must accept Terms and Conditions to continue" }, 400, origin);
      }

      const acceptedTermsAt = existing?.accepted_terms_at ?? new Date().toISOString();

      const { data, error } = await supabase
        .from("user_profiles")
        .upsert(
          {
            user_id: userId,
            email,
            full_name: fullName,
            age,
            gender,
            preferred_language: language,
            accepted_terms_at: acceptedTermsAt,
            terms_version: "1.0",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" },
        )
        .select()
        .single();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ profile: data }, 200, origin);
    }

    if (req.method === "PATCH" && route === "/settings") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }
      const language = typeof body.preferred_language === "string" ? body.preferred_language : "";
      if (!ALLOWED_LANGUAGES.has(language)) {
        return json({ error: "Invalid language value" }, 400, origin);
      }
      const { data, error } = await supabase
        .from("user_profiles")
        .update({ preferred_language: language, updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .select()
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ profile: data ?? null }, 200, origin);
    }

    if (req.method === "GET" && route === "/measurements") {
      const fromParam = url.searchParams.get("from");
      const toParam = url.searchParams.get("to");
      const limitParam = Number(url.searchParams.get("limit") ?? "300");
      const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.round(limitParam), 1), 1000) : 300;

      let query = supabase
        .from("measurements")
        .select("*")
        .eq("user_id", userId)
        .order("measured_at", { ascending: false })
        .limit(limit);

      if (fromParam && !Number.isNaN(Date.parse(fromParam))) {
        query = query.gte("measured_at", fromParam);
      }
      if (toParam && !Number.isNaN(Date.parse(toParam))) {
        query = query.lte("measured_at", toParam);
      }

      const { data, error } = await query;
      if (error) return json({ error: error.message }, 500, origin);
      return json({ measurements: data ?? [] }, 200, origin);
    }

    if (req.method === "POST" && route === "/measurements") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }

      const mode = typeof body.mode === "string" ? body.mode : "";
      const bpm = toBoundedNumber(body.bpm, 30, 240);
      const signalQuality = toBoundedNumber(body.signal_quality, 0, 100);
      const durationSeconds = toBoundedNumber(body.duration_seconds, 1, 3600);

      if (!ALLOWED_MODES.has(mode) || bpm === null || signalQuality === null || durationSeconds === null) {
        return json({ error: "Invalid measurement payload" }, 400, origin);
      }

      const measuredAt =
        typeof body.measured_at === "string" && !Number.isNaN(Date.parse(body.measured_at))
          ? new Date(body.measured_at).toISOString()
          : new Date().toISOString();

      const payload = {
        user_id: userId,
        measured_at: measuredAt,
        mode,
        bpm: Number(bpm.toFixed(1)),
        hrv_rmssd: toBoundedNumber(body.hrv_rmssd, 0, 500),
        hrv_sdnn: toBoundedNumber(body.hrv_sdnn, 0, 500),
        respiratory_rate: toBoundedNumber(body.respiratory_rate, 4, 60),
        perfusion_index: toBoundedNumber(body.perfusion_index, 0, 100),
        stress_index:
          typeof body.stress_index === "number" && Number.isFinite(body.stress_index)
            ? Math.min(100, Math.max(0, Math.round(body.stress_index)))
            : null,
        signal_quality: Math.round(signalQuality),
        rhythm_regularity: toBoundedNumber(body.rhythm_regularity, 0, 100),
        duration_seconds: Math.round(durationSeconds),
        detected_pulses:
          typeof body.detected_pulses === "number" && Number.isFinite(body.detected_pulses)
            ? Math.min(5000, Math.max(0, Math.round(body.detected_pulses)))
            : 0,
        torch_used: Boolean(body.torch_used),
        avg_fps: toBoundedNumber(body.avg_fps, 0, 240),
        dominant_channel:
          typeof body.dominant_channel === "string" ? body.dominant_channel.slice(0, 32) : null,
        bpm_series: Array.isArray(body.bpm_series) ? body.bpm_series.slice(0, 300) : [],
        waveform_snapshot: Array.isArray(body.waveform_snapshot)
          ? body.waveform_snapshot.slice(0, 300)
          : [],
        suggestions: Array.isArray(body.suggestions) ? body.suggestions.slice(0, 20) : [],
      };

      const { data, error } = await supabase
        .from("measurements")
        .insert(payload)
        .select()
        .single();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ measurement: data }, 201, origin);
    }

    if (req.method === "DELETE" && route === "/measurements") {
      const { error } = await supabase.from("measurements").delete().eq("user_id", userId);
      if (error) return json({ error: error.message }, 500, origin);
      return json({ cleared: true }, 200, origin);
    }

    if (req.method === "DELETE" && route.startsWith("/measurements/")) {
      const id = route.slice("/measurements/".length);
      if (!UUID_RE.test(id)) {
        return json({ error: "Invalid measurement id" }, 400, origin);
      }
      const { error } = await supabase
        .from("measurements")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
      if (error) return json({ error: error.message }, 500, origin);
      return json({ deleted: true }, 200, origin);
    }

    return json({ error: "Not found" }, 404, origin);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Internal error" }, 500, origin);
  }
});
