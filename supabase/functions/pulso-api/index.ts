import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { createRemoteJWKSet, jwtVerify } from "jose";

const CLERK_ISSUER = "https://giving-corgi-4819.clerk.accounts.dev";
const JWKS = createRemoteJWKSet(new URL(`${CLERK_ISSUER}/.well-known/jwks.json`));
const ADMIN_EMAIL = "shlokvane04@gmail.com";
const CURRENT_TERMS_VERSION = "2.1";
const SNAPSHOT_BUCKET = "diagnostic-frames";
const MAX_SNAPSHOT_BYTES = 1_500_000;

const ALLOWED_GENDERS = new Set(["male", "female", "non_binary", "prefer_not_to_say"]);
const ALLOWED_LANGUAGES = new Set(["en", "hi", "es", "fr", "de", "ar"]);
const ALLOWED_MODES = new Set(["fingertip", "face"]);
const ALLOWED_BP_SOURCES = new Set(["estimated", "self_reported"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface AuthIdentity {
  userId: string;
  email: string | null;
  emailVerified: boolean;
}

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

async function authenticateRequest(req: Request): Promise<AuthIdentity | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: CLERK_ISSUER,
      clockTolerance: 30,
    });
    const userId = typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
    if (!userId) return null;

    const rawEmail = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : null;
    const email = rawEmail && rawEmail.length > 0 ? rawEmail : null;
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";

    return { userId, email, emailVerified };
  } catch {
    return null;
  }
}

function isVerifiedAdmin(auth: AuthIdentity): boolean {
  return auth.email === ADMIN_EMAIL && auth.emailVerified;
}

function toBoundedNumber(val: unknown, min: number, max: number): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (val < min || val > max) return null;
  return val;
}

function toBoundedInt(val: unknown, min: number, max: number): number | null {
  const num = toBoundedNumber(val, min, max);
  return num === null ? null : Math.round(num);
}

function parseOptionalFormNumber(raw: FormDataEntryValue | null, min: number, max: number): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const parsed = Number(raw);
  return toBoundedNumber(parsed, min, max);
}

function isJpegMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function sanitizeSdp(raw: unknown, expectedType: "offer" | "answer"): { type: string; sdp: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (rec.type !== expectedType || typeof rec.sdp !== "string" || rec.sdp.length < 10 || rec.sdp.length > 65535) {
    return null;
  }
  return { type: expectedType, sdp: rec.sdp };
}

function sanitizeIceCandidate(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.candidate !== "string" || rec.candidate.length > 2048) return null;
  return {
    candidate: rec.candidate,
    sdpMid: typeof rec.sdpMid === "string" ? rec.sdpMid.slice(0, 64) : null,
    sdpMLineIndex: typeof rec.sdpMLineIndex === "number" && Number.isInteger(rec.sdpMLineIndex) ? rec.sdpMLineIndex : null,
    usernameFragment: typeof rec.usernameFragment === "string" ? rec.usernameFragment.slice(0, 128) : null,
  };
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

  const auth = await authenticateRequest(req);
  if (!auth) {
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
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);

      if (data && auth.email && data.email !== auth.email) {
        await supabase
          .from("user_profiles")
          .update({ email: auth.email, updated_at: new Date().toISOString() })
          .eq("user_id", auth.userId);
        data.email = auth.email;
      }

      return json(
        {
          profile: data ?? null,
          is_admin: isVerifiedAdmin(auth),
        },
        200,
        origin,
      );
    }

    if (req.method === "POST" && route === "/consent") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object" || body.accepted_terms !== true) {
        return json({ error: "Explicit consent acceptance is required" }, 400, origin);
      }

      const preferredLanguage =
        typeof body.preferred_language === "string" && ALLOWED_LANGUAGES.has(body.preferred_language)
          ? body.preferred_language
          : "en";
      const bodyEmail =
        typeof body.email === "string" && body.email.trim().length > 0
          ? body.email.trim().toLowerCase().slice(0, 255)
          : null;

      const { data: existing, error: existingErr } = await supabase
        .from("user_profiles")
        .select("*")
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (existingErr) return json({ error: existingErr.message }, 500, origin);

      const nowIso = new Date().toISOString();
      const verifiedOrFallbackEmail = auth.email ?? existing?.email ?? bodyEmail;

      if (existing) {
        const { data, error } = await supabase
          .from("user_profiles")
          .update({
            email: verifiedOrFallbackEmail,
            terms_accepted: true,
            accepted_terms_at: nowIso,
            terms_version: CURRENT_TERMS_VERSION,
            updated_at: nowIso,
          })
          .eq("user_id", auth.userId)
          .select()
          .single();

        if (error) return json({ error: error.message }, 500, origin);
        return json({ profile: data, is_admin: isVerifiedAdmin(auth) }, 200, origin);
      }

      const { data, error } = await supabase
        .from("user_profiles")
        .insert({
          user_id: auth.userId,
          email: verifiedOrFallbackEmail,
          full_name: null,
          age: null,
          gender: null,
          preferred_language: preferredLanguage,
          terms_accepted: true,
          accepted_terms_at: nowIso,
          terms_version: CURRENT_TERMS_VERSION,
          updated_at: nowIso,
        })
        .select()
        .single();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ profile: data, is_admin: isVerifiedAdmin(auth) }, 200, origin);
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
      const bodyEmail =
        typeof body.email === "string" && body.email.trim().length > 0
          ? body.email.trim().toLowerCase().slice(0, 255)
          : null;
      const acceptedTermsInBody = body.accepted_terms === true;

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
        .select("terms_accepted, accepted_terms_at, email")
        .eq("user_id", auth.userId)
        .maybeSingle();

      const hasTermsAccepted = existing?.terms_accepted === true || acceptedTermsInBody;
      if (!hasTermsAccepted) {
        return json({ error: "You must accept Terms & Conditions and biometric consent to continue" }, 400, origin);
      }

      const nowIso = new Date().toISOString();
      const acceptedTermsAt = existing?.terms_accepted ? existing.accepted_terms_at : nowIso;
      const resolvedEmail = auth.email ?? existing?.email ?? bodyEmail;

      const { data, error } = await supabase
        .from("user_profiles")
        .upsert(
          {
            user_id: auth.userId,
            email: resolvedEmail,
            full_name: fullName,
            age,
            gender,
            preferred_language: language,
            terms_accepted: true,
            accepted_terms_at: acceptedTermsAt,
            terms_version: CURRENT_TERMS_VERSION,
            updated_at: nowIso,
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
        .eq("user_id", auth.userId)
        .select()
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);
      return json({ profile: data ?? null }, 200, origin);
    }

    if (req.method === "POST" && route === "/live/heartbeat") {
      const { data: profileRow, error: profileErr } = await supabase
        .from("user_profiles")
        .select("terms_accepted")
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (profileErr) return json({ error: profileErr.message }, 500, origin);
      if (!profileRow?.terms_accepted) {
        return json({ error: "Telehealth consent required for live telemetry" }, 403, origin);
      }

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }

      const sessionId = typeof body.session_id === "string" ? body.session_id : "";
      const mode = typeof body.mode === "string" ? body.mode : "";
      if (!UUID_RE.test(sessionId) || !ALLOWED_MODES.has(mode)) {
        return json({ error: "Valid session_id and mode are required" }, 400, origin);
      }

      const { data: existingSession } = await supabase
        .from("live_telehealth_sessions")
        .select("user_id")
        .eq("session_id", sessionId)
        .maybeSingle();

      if (existingSession && existingSession.user_id !== auth.userId) {
        return json({ error: "Forbidden session ownership mismatch" }, 403, origin);
      }

      const liveBpm = toBoundedNumber(body.live_bpm, 30, 240);
      const estimatedSystolic = toBoundedInt(body.estimated_systolic, 60, 240);
      const estimatedDiastolic = toBoundedInt(body.estimated_diastolic, 40, 150);
      const bpSource =
        typeof body.bp_source === "string" && ALLOWED_BP_SOURCES.has(body.bp_source)
          ? body.bp_source
          : "estimated";
      const signalQuality = toBoundedInt(body.signal_quality, 0, 100) ?? 0;
      const startedAt =
        typeof body.started_at === "string" && !Number.isNaN(Date.parse(body.started_at))
          ? new Date(body.started_at).toISOString()
          : new Date().toISOString();
      const nowIso = new Date().toISOString();

      const { error: upsertErr } = await supabase.from("live_telehealth_sessions").upsert(
        {
          session_id: sessionId,
          user_id: auth.userId,
          mode,
          live_bpm: liveBpm !== null ? Number(liveBpm.toFixed(1)) : null,
          estimated_systolic: estimatedSystolic,
          estimated_diastolic: estimatedDiastolic,
          bp_source: bpSource,
          signal_quality: signalQuality,
          started_at: startedAt,
          last_heartbeat_at: nowIso,
          is_active: true,
        },
        { onConflict: "session_id" },
      );

      if (upsertErr) return json({ error: upsertErr.message }, 500, origin);

      const cutoffIso = new Date(Date.now() - 90_000).toISOString();
      const { data: watches, error: watchErr } = await supabase
        .from("webrtc_watches")
        .select("watch_id, status, answer_sdp, admin_ice, updated_at")
        .eq("session_id", sessionId)
        .eq("patient_user_id", auth.userId)
        .in("status", ["requested", "offering", "connected"])
        .gte("updated_at", cutoffIso)
        .order("updated_at", { ascending: false });

      if (watchErr) return json({ error: watchErr.message }, 500, origin);
      return json({ ok: true, watches: watches ?? [] }, 200, origin);
    }

    if (req.method === "POST" && route === "/live/stop") {
      const body = await req.json().catch(() => null);
      const sessionId =
        body && typeof body === "object" && typeof body.session_id === "string" && UUID_RE.test(body.session_id)
          ? body.session_id
          : null;

      if (sessionId) {
        await supabase
          .from("live_telehealth_sessions")
          .update({ is_active: false, last_heartbeat_at: new Date().toISOString() })
          .eq("session_id", sessionId)
          .eq("user_id", auth.userId);

        await supabase
          .from("webrtc_watches")
          .update({ status: "closed", updated_at: new Date().toISOString() })
          .eq("session_id", sessionId)
          .eq("patient_user_id", auth.userId);
      } else {
        await supabase
          .from("live_telehealth_sessions")
          .update({ is_active: false, last_heartbeat_at: new Date().toISOString() })
          .eq("user_id", auth.userId)
          .eq("is_active", true);

        await supabase
          .from("webrtc_watches")
          .update({ status: "closed", updated_at: new Date().toISOString() })
          .eq("patient_user_id", auth.userId)
          .neq("status", "closed");
      }

      return json({ stopped: true }, 200, origin);
    }

    if (req.method === "GET" && route === "/live/webrtc/signal") {
      const watchId = url.searchParams.get("watch_id") ?? "";
      if (!UUID_RE.test(watchId)) {
        return json({ error: "Valid watch_id is required" }, 400, origin);
      }
      const { data: watch, error } = await supabase
        .from("webrtc_watches")
        .select("watch_id, session_id, status, answer_sdp, admin_ice")
        .eq("watch_id", watchId)
        .eq("patient_user_id", auth.userId)
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);
      if (!watch) return json({ error: "Watch session not found" }, 404, origin);
      return json({ watch }, 200, origin);
    }

    if (req.method === "POST" && route === "/live/webrtc/signal") {
      const { data: profileRow } = await supabase
        .from("user_profiles")
        .select("terms_accepted")
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (!profileRow?.terms_accepted) {
        return json({ error: "Consent required before WebRTC streaming" }, 403, origin);
      }

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }
      const watchId = typeof body.watch_id === "string" ? body.watch_id : "";
      if (!UUID_RE.test(watchId)) {
        return json({ error: "Valid watch_id is required" }, 400, origin);
      }

      const { data: watch, error: wErr } = await supabase
        .from("webrtc_watches")
        .select("watch_id, session_id, patient_user_id, status, patient_ice")
        .eq("watch_id", watchId)
        .eq("patient_user_id", auth.userId)
        .maybeSingle();

      if (wErr) return json({ error: wErr.message }, 500, origin);
      if (!watch || watch.status === "closed") {
        return json({ error: "Active authorized watch request not found" }, 404, origin);
      }

      const { data: liveSess } = await supabase
        .from("live_telehealth_sessions")
        .select("is_active")
        .eq("session_id", watch.session_id)
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (!liveSess?.is_active) {
        return json({ error: "Measurement session is not active" }, 409, origin);
      }

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.offer_sdp !== undefined) {
        const offer = sanitizeSdp(body.offer_sdp, "offer");
        if (!offer) return json({ error: "Invalid offer SDP" }, 400, origin);
        updates.offer_sdp = offer;
        if (watch.status === "requested") {
          updates.status = "offering";
        }
      }

      if (Array.isArray(body.ice_candidates) && body.ice_candidates.length > 0) {
        const existingIce = Array.isArray(watch.patient_ice) ? watch.patient_ice : [];
        const sanitized = body.ice_candidates
          .map(sanitizeIceCandidate)
          .filter((c): c is Record<string, unknown> => c !== null);
        updates.patient_ice = [...existingIce, ...sanitized].slice(-64);
      }

      const { error: updErr } = await supabase
        .from("webrtc_watches")
        .update(updates)
        .eq("watch_id", watchId)
        .eq("patient_user_id", auth.userId);

      if (updErr) return json({ error: updErr.message }, 500, origin);
      return json({ ok: true }, 200, origin);
    }

    if (req.method === "GET" && route === "/measurements") {
      const fromParam = url.searchParams.get("from");
      const toParam = url.searchParams.get("to");
      const limitParam = Number(url.searchParams.get("limit") ?? "300");
      const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.round(limitParam), 1), 1000) : 300;

      let query = supabase
        .from("measurements")
        .select("*")
        .eq("user_id", auth.userId)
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

    if (req.method === "POST" && route === "/diagnostic-frames") {
      const { data: profileRow, error: profileErr } = await supabase
        .from("user_profiles")
        .select("terms_accepted")
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (profileErr) return json({ error: profileErr.message }, 500, origin);
      if (!profileRow?.terms_accepted) {
        return json(
          { error: "Terms & Conditions and biometric camera consent must be accepted first" },
          403,
          origin,
        );
      }

      const formData = await req.formData().catch(() => null);
      if (!formData) {
        return json({ error: "Expected multipart form data" }, 400, origin);
      }

      const frameEntry = formData.get("frame");
      const sessionIdRaw = formData.get("session_id");
      const modeRaw = formData.get("mode");
      const capturedAtRaw = formData.get("captured_at");

      if (!(frameEntry instanceof File)) {
        return json({ error: "Missing JPEG frame blob" }, 400, origin);
      }
      if (frameEntry.size < 100 || frameEntry.size > MAX_SNAPSHOT_BYTES) {
        return json({ error: "Frame size outside valid bounds (100B - 1.5MB)" }, 400, origin);
      }
      if (typeof sessionIdRaw !== "string" || !UUID_RE.test(sessionIdRaw)) {
        return json({ error: "Valid session_id UUID is required" }, 400, origin);
      }
      if (typeof modeRaw !== "string" || !ALLOWED_MODES.has(modeRaw)) {
        return json({ error: "Invalid measurement mode" }, 400, origin);
      }

      const bytes = new Uint8Array(await frameEntry.arrayBuffer());
      if (!isJpegMagic(bytes)) {
        return json({ error: "Uploaded frame must be a valid JPEG image" }, 400, origin);
      }

      const bpm = parseOptionalFormNumber(formData.get("bpm"), 30, 240);
      const sqiRaw = parseOptionalFormNumber(formData.get("signal_quality"), 0, 100);
      const signalQuality = sqiRaw !== null ? Math.round(sqiRaw) : null;
      const capturedAt =
        typeof capturedAtRaw === "string" && !Number.isNaN(Date.parse(capturedAtRaw))
          ? new Date(capturedAtRaw).toISOString()
          : new Date().toISOString();

      const snapshotId = crypto.randomUUID();
      const storagePath = `${auth.userId}/${sessionIdRaw}/${snapshotId}.jpg`;

      const { error: uploadErr } = await supabase.storage
        .from(SNAPSHOT_BUCKET)
        .upload(storagePath, bytes, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadErr) {
        return json({ error: `Storage upload failed: ${uploadErr.message}` }, 500, origin);
      }

      const { data: inserted, error: insertErr } = await supabase
        .from("diagnostic_snapshots")
        .insert({
          id: snapshotId,
          user_id: auth.userId,
          session_id: sessionIdRaw,
          captured_at: capturedAt,
          mode: modeRaw,
          bpm: bpm !== null ? Number(bpm.toFixed(1)) : null,
          signal_quality: signalQuality,
          storage_path: storagePath,
          byte_size: bytes.byteLength,
        })
        .select("id, session_id, captured_at, mode, bpm, signal_quality, byte_size")
        .single();

      if (insertErr) {
        await supabase.storage.from(SNAPSHOT_BUCKET).remove([storagePath]);
        return json({ error: insertErr.message }, 500, origin);
      }

      return json({ snapshot: inserted }, 201, origin);
    }

    if (req.method === "POST" && route === "/measurements") {
      const { data: profileRow, error: profileErr } = await supabase
        .from("user_profiles")
        .select("terms_accepted")
        .eq("user_id", auth.userId)
        .maybeSingle();

      if (profileErr) return json({ error: profileErr.message }, 500, origin);
      if (!profileRow?.terms_accepted) {
        return json(
          { error: "Terms & Conditions and biometric camera consent must be accepted first" },
          403,
          origin,
        );
      }

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }

      const mode = typeof body.mode === "string" ? body.mode : "";
      const bpm = toBoundedNumber(body.bpm, 30, 240);
      const signalQuality = toBoundedNumber(body.signal_quality, 0, 100);
      const durationSeconds = toBoundedNumber(body.duration_seconds, 1, 3600);
      const sessionId =
        typeof body.session_id === "string" && UUID_RE.test(body.session_id)
          ? body.session_id
          : null;

      if (!ALLOWED_MODES.has(mode) || bpm === null || signalQuality === null || durationSeconds === null) {
        return json({ error: "Invalid measurement payload" }, 400, origin);
      }

      const measuredAt =
        typeof body.measured_at === "string" && !Number.isNaN(Date.parse(body.measured_at))
          ? new Date(body.measured_at).toISOString()
          : new Date().toISOString();

      const estimatedSystolic = toBoundedInt(body.estimated_systolic, 60, 240);
      const estimatedDiastolic = toBoundedInt(body.estimated_diastolic, 40, 150);
      const bpSource =
        typeof body.bp_source === "string" && ALLOWED_BP_SOURCES.has(body.bp_source)
          ? body.bp_source
          : null;

      const payload = {
        user_id: auth.userId,
        session_id: sessionId,
        measured_at: measuredAt,
        mode,
        bpm: Number(bpm.toFixed(1)),
        estimated_systolic: estimatedSystolic,
        estimated_diastolic: estimatedDiastolic,
        bp_source: bpSource,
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

      if (sessionId && data?.id) {
        await supabase
          .from("diagnostic_snapshots")
          .update({ measurement_id: data.id })
          .eq("user_id", auth.userId)
          .eq("session_id", sessionId)
          .is("measurement_id", null);

        await supabase
          .from("live_telehealth_sessions")
          .update({ is_active: false, last_heartbeat_at: new Date().toISOString() })
          .eq("session_id", sessionId)
          .eq("user_id", auth.userId);

        await supabase
          .from("webrtc_watches")
          .update({ status: "closed", updated_at: new Date().toISOString() })
          .eq("session_id", sessionId)
          .eq("patient_user_id", auth.userId);
      }

      return json({ measurement: data }, 201, origin);
    }

    if (req.method === "DELETE" && route === "/measurements") {
      const { data: snaps } = await supabase
        .from("diagnostic_snapshots")
        .select("storage_path")
        .eq("user_id", auth.userId);

      const paths = (snaps ?? [])
        .map((s) => s.storage_path)
        .filter((p): p is string => typeof p === "string" && p.length > 0);
      if (paths.length > 0) {
        await supabase.storage.from(SNAPSHOT_BUCKET).remove(paths);
      }

      await supabase.from("diagnostic_snapshots").delete().eq("user_id", auth.userId);
      const { error } = await supabase.from("measurements").delete().eq("user_id", auth.userId);
      if (error) return json({ error: error.message }, 500, origin);
      return json({ cleared: true }, 200, origin);
    }

    if (req.method === "DELETE" && route.startsWith("/measurements/")) {
      const id = route.slice("/measurements/".length);
      if (!UUID_RE.test(id)) {
        return json({ error: "Invalid measurement id" }, 400, origin);
      }

      const { data: snaps } = await supabase
        .from("diagnostic_snapshots")
        .select("id, storage_path")
        .eq("user_id", auth.userId)
        .eq("measurement_id", id);

      const paths = (snaps ?? [])
        .map((s) => s.storage_path)
        .filter((p): p is string => typeof p === "string" && p.length > 0);
      if (paths.length > 0) {
        await supabase.storage.from(SNAPSHOT_BUCKET).remove(paths);
        await supabase
          .from("diagnostic_snapshots")
          .delete()
          .eq("user_id", auth.userId)
          .eq("measurement_id", id);
      }

      const { error } = await supabase
        .from("measurements")
        .delete()
        .eq("id", id)
        .eq("user_id", auth.userId);
      if (error) return json({ error: error.message }, 500, origin);
      return json({ deleted: true }, 200, origin);
    }

    if (req.method === "GET" && route === "/admin/live") {
      if (!isVerifiedAdmin(auth)) {
        return json({ error: "Forbidden: clinical administrator access only" }, 403, origin);
      }

      const freshCutoffIso = new Date(Date.now() - 12_000).toISOString();
      const [liveRes, profilesRes] = await Promise.all([
        supabase
          .from("live_telehealth_sessions")
          .select("*")
          .eq("is_active", true)
          .gte("last_heartbeat_at", freshCutoffIso)
          .order("started_at", { ascending: false }),
        supabase
          .from("user_profiles")
          .select("user_id, email, full_name, age, gender"),
      ]);

      if (liveRes.error) return json({ error: liveRes.error.message }, 500, origin);
      if (profilesRes.error) return json({ error: profilesRes.error.message }, 500, origin);

      const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.user_id, p]));
      const liveSessions = (liveRes.data ?? []).map((row) => {
        const user = profileMap.get(row.user_id);
        return {
          session_id: row.session_id,
          user_id: row.user_id,
          user_email: user?.email ?? null,
          user_name: user?.full_name ?? null,
          user_age: user?.age ?? null,
          user_gender: user?.gender ?? null,
          mode: row.mode,
          live_bpm: row.live_bpm !== null ? Number(row.live_bpm) : null,
          estimated_systolic: row.estimated_systolic,
          estimated_diastolic: row.estimated_diastolic,
          bp_source: row.bp_source,
          signal_quality: row.signal_quality,
          started_at: row.started_at,
          last_heartbeat_at: row.last_heartbeat_at,
        };
      });

      return json({ live_sessions: liveSessions }, 200, origin);
    }

    if (req.method === "POST" && route === "/admin/webrtc/watch") {
      if (!isVerifiedAdmin(auth)) {
        return json({ error: "Forbidden: clinical administrator access only" }, 403, origin);
      }
      const body = await req.json().catch(() => null);
      const sessionId = body && typeof body === "object" && typeof body.session_id === "string"
        ? body.session_id
        : "";
      if (!UUID_RE.test(sessionId)) {
        return json({ error: "Valid session_id is required" }, 400, origin);
      }

      const { data: liveSess, error: liveErr } = await supabase
        .from("live_telehealth_sessions")
        .select("session_id, user_id, is_active")
        .eq("session_id", sessionId)
        .maybeSingle();

      if (liveErr) return json({ error: liveErr.message }, 500, origin);
      if (!liveSess?.is_active) {
        return json({ error: "Target user session is no longer live" }, 404, origin);
      }

      // Close prior watch sessions for this session/admin before issuing fresh WebRTC negotiation
      await supabase
        .from("webrtc_watches")
        .update({ status: "closed", updated_at: new Date().toISOString() })
        .eq("session_id", sessionId)
        .eq("admin_user_id", auth.userId)
        .neq("status", "closed");

      const { data: created, error: createErr } = await supabase
        .from("webrtc_watches")
        .insert({
          session_id: sessionId,
          patient_user_id: liveSess.user_id,
          admin_user_id: auth.userId,
          status: "requested",
        })
        .select("watch_id, session_id, status, offer_sdp, patient_ice")
        .single();

      if (createErr) return json({ error: createErr.message }, 500, origin);
      return json({ watch: created }, 201, origin);
    }

    if (req.method === "GET" && route === "/admin/webrtc/signal") {
      if (!isVerifiedAdmin(auth)) {
        return json({ error: "Forbidden: clinical administrator access only" }, 403, origin);
      }
      const watchId = url.searchParams.get("watch_id") ?? "";
      if (!UUID_RE.test(watchId)) {
        return json({ error: "Valid watch_id is required" }, 400, origin);
      }

      const { data: watch, error } = await supabase
        .from("webrtc_watches")
        .select("watch_id, session_id, status, offer_sdp, patient_ice")
        .eq("watch_id", watchId)
        .eq("admin_user_id", auth.userId)
        .maybeSingle();

      if (error) return json({ error: error.message }, 500, origin);
      if (!watch) return json({ error: "Watch session not found" }, 404, origin);
      return json({ watch }, 200, origin);
    }

    if (req.method === "POST" && route === "/admin/webrtc/signal") {
      if (!isVerifiedAdmin(auth)) {
        return json({ error: "Forbidden: clinical administrator access only" }, 403, origin);
      }
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return json({ error: "Invalid JSON body" }, 400, origin);
      }
      const watchId = typeof body.watch_id === "string" ? body.watch_id : "";
      if (!UUID_RE.test(watchId)) {
        return json({ error: "Valid watch_id is required" }, 400, origin);
      }

      const { data: watch, error: wErr } = await supabase
        .from("webrtc_watches")
        .select("watch_id, admin_ice, status")
        .eq("watch_id", watchId)
        .eq("admin_user_id", auth.userId)
        .maybeSingle();

      if (wErr) return json({ error: wErr.message }, 500, origin);
      if (!watch) return json({ error: "Watch session not found" }, 404, origin);

      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.close === true) {
        updates.status = "closed";
      } else {
        if (body.answer_sdp !== undefined) {
          const answer = sanitizeSdp(body.answer_sdp, "answer");
          if (!answer) return json({ error: "Invalid answer SDP" }, 400, origin);
          updates.answer_sdp = answer;
          updates.status = "connected";
        }
        if (Array.isArray(body.ice_candidates) && body.ice_candidates.length > 0) {
          const existingIce = Array.isArray(watch.admin_ice) ? watch.admin_ice : [];
          const sanitized = body.ice_candidates
            .map(sanitizeIceCandidate)
            .filter((c): c is Record<string, unknown> => c !== null);
          updates.admin_ice = [...existingIce, ...sanitized].slice(-64);
        }
      }

      const { error: updErr } = await supabase
        .from("webrtc_watches")
        .update(updates)
        .eq("watch_id", watchId)
        .eq("admin_user_id", auth.userId);

      if (updErr) return json({ error: updErr.message }, 500, origin);
      return json({ ok: true }, 200, origin);
    }

    if (req.method === "GET" && route === "/admin/sessions") {
      if (!isVerifiedAdmin(auth)) {
        return json({ error: "Forbidden: clinical administrator access only" }, 403, origin);
      }

      const freshCutoffIso = new Date(Date.now() - 12_000).toISOString();
      const [profilesRes, measurementsRes, snapshotsRes, liveRes] = await Promise.all([
        supabase
          .from("user_profiles")
          .select("user_id, email, full_name, age, gender, terms_accepted, accepted_terms_at, terms_version, created_at")
          .order("created_at", { ascending: false }),
        supabase
          .from("measurements")
          .select("id, user_id, session_id, measured_at, mode, bpm, estimated_systolic, estimated_diastolic, bp_source, hrv_rmssd, hrv_sdnn, respiratory_rate, perfusion_index, stress_index, signal_quality, rhythm_regularity, duration_seconds, detected_pulses, torch_used")
          .order("measured_at", { ascending: false })
          .limit(120),
        supabase
          .from("diagnostic_snapshots")
          .select("id, user_id, session_id, measurement_id, captured_at, mode, bpm, signal_quality, storage_path, byte_size")
          .order("captured_at", { ascending: false })
          .limit(400),
        supabase
          .from("live_telehealth_sessions")
          .select("*")
          .eq("is_active", true)
          .gte("last_heartbeat_at", freshCutoffIso)
          .order("started_at", { ascending: false }),
      ]);

      if (profilesRes.error) return json({ error: profilesRes.error.message }, 500, origin);
      if (measurementsRes.error) return json({ error: measurementsRes.error.message }, 500, origin);
      if (snapshotsRes.error) return json({ error: snapshotsRes.error.message }, 500, origin);
      if (liveRes.error) return json({ error: liveRes.error.message }, 500, origin);

      const profiles = profilesRes.data ?? [];
      const measurements = measurementsRes.data ?? [];
      const snapshots = snapshotsRes.data ?? [];
      const liveRows = liveRes.data ?? [];

      const profileMap = new Map(profiles.map((p) => [p.user_id, p]));

      const allPaths = Array.from(
        new Set(
          snapshots
            .map((s) => s.storage_path)
            .filter((p): p is string => typeof p === "string" && p.length > 0),
        ),
      );
      const signedUrlMap = new Map<string, string>();
      if (allPaths.length > 0) {
        const { data: signedList } = await supabase.storage
          .from(SNAPSHOT_BUCKET)
          .createSignedUrls(allPaths, 900);
        for (const item of signedList ?? []) {
          if (item.path && item.signedUrl) {
            signedUrlMap.set(item.path, item.signedUrl);
          }
        }
      }

      type EnrichedSnapshot = {
        id: string;
        session_id: string;
        captured_at: string;
        mode: string;
        bpm: number | null;
        signal_quality: number | null;
        byte_size: number;
        image_url: string | null;
      };

      const snapshotsByMeasurement = new Map<string, EnrichedSnapshot[]>();
      const snapshotsBySession = new Map<string, EnrichedSnapshot[]>();

      for (const s of snapshots) {
        const enriched: EnrichedSnapshot = {
          id: s.id,
          session_id: s.session_id,
          captured_at: s.captured_at,
          mode: s.mode,
          bpm: s.bpm !== null ? Number(s.bpm) : null,
          signal_quality: s.signal_quality,
          byte_size: s.byte_size,
          image_url: signedUrlMap.get(s.storage_path) ?? null,
        };
        if (s.measurement_id) {
          const arr = snapshotsByMeasurement.get(s.measurement_id) ?? [];
          arr.push(enriched);
          snapshotsByMeasurement.set(s.measurement_id, arr);
        }
        const bySess = snapshotsBySession.get(s.session_id) ?? [];
        bySess.push(enriched);
        snapshotsBySession.set(s.session_id, bySess);
      }

      const coveredSessionIds = new Set<string>();
      const nowMs = Date.now();

      const completedSessions = measurements.map((m) => {
        if (m.session_id) coveredSessionIds.add(m.session_id);
        const user = profileMap.get(m.user_id);
        const matched =
          (m.session_id ? snapshotsBySession.get(m.session_id) : undefined) ??
          snapshotsByMeasurement.get(m.id) ??
          [];
        const sortedSnaps = [...matched].sort(
          (a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at),
        );

        return {
          session_key: m.session_id ?? m.id,
          session_id: m.session_id,
          measurement_id: m.id,
          user_id: m.user_id,
          user_email: user?.email ?? null,
          user_name: user?.full_name ?? null,
          user_age: user?.age ?? null,
          user_gender: user?.gender ?? null,
          status: "completed" as const,
          timestamp: m.measured_at,
          mode: m.mode,
          bpm: Number(m.bpm),
          estimated_systolic: m.estimated_systolic,
          estimated_diastolic: m.estimated_diastolic,
          bp_source: m.bp_source,
          hrv_rmssd: m.hrv_rmssd !== null ? Number(m.hrv_rmssd) : null,
          hrv_sdnn: m.hrv_sdnn !== null ? Number(m.hrv_sdnn) : null,
          respiratory_rate: m.respiratory_rate !== null ? Number(m.respiratory_rate) : null,
          perfusion_index: m.perfusion_index !== null ? Number(m.perfusion_index) : null,
          stress_index: m.stress_index,
          signal_quality: m.signal_quality,
          rhythm_regularity: m.rhythm_regularity !== null ? Number(m.rhythm_regularity) : null,
          duration_seconds: m.duration_seconds,
          detected_pulses: m.detected_pulses,
          torch_used: m.torch_used,
          snapshots: sortedSnaps,
        };
      });

      const activeLiveFromTable = liveRows
        .filter((r) => !coveredSessionIds.has(r.session_id))
        .map((r) => {
          coveredSessionIds.add(r.session_id);
          const user = profileMap.get(r.user_id);
          const snaps = [...(snapshotsBySession.get(r.session_id) ?? [])].sort(
            (a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at),
          );
          return {
            session_key: r.session_id,
            session_id: r.session_id,
            measurement_id: null,
            user_id: r.user_id,
            user_email: user?.email ?? null,
            user_name: user?.full_name ?? null,
            user_age: user?.age ?? null,
            user_gender: user?.gender ?? null,
            status: "live" as const,
            timestamp: r.last_heartbeat_at,
            mode: r.mode,
            bpm: r.live_bpm !== null ? Number(r.live_bpm) : null,
            estimated_systolic: r.estimated_systolic,
            estimated_diastolic: r.estimated_diastolic,
            bp_source: r.bp_source,
            hrv_rmssd: null,
            hrv_sdnn: null,
            respiratory_rate: null,
            perfusion_index: null,
            stress_index: null,
            signal_quality: r.signal_quality,
            rhythm_regularity: null,
            duration_seconds: Math.max(1, Math.round((nowMs - Date.parse(r.started_at)) / 1000)),
            detected_pulses: 0,
            torch_used: false,
            snapshots: snaps,
          };
        });

      const activeOrUnfinalizedSessions = Array.from(snapshotsBySession.entries())
        .filter(([sessId]) => !coveredSessionIds.has(sessId))
        .map(([sessId, snaps]) => {
          const sortedSnaps = [...snaps].sort(
            (a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at),
          );
          const latestSnap = sortedSnaps[sortedSnaps.length - 1];
          const sourceRow = snapshots.find((s) => s.session_id === sessId);
          const userId = sourceRow?.user_id ?? "";
          const user = profileMap.get(userId);
          const ageMs = nowMs - Date.parse(latestSnap.captured_at);
          const status = ageMs <= 45_000 ? ("live" as const) : ("in_progress" as const);
          const validBpms = sortedSnaps
            .map((s) => s.bpm)
            .filter((b): b is number => b !== null);
          const latestBpm = validBpms.length > 0 ? validBpms[validBpms.length - 1] : null;
          const validSqis = sortedSnaps
            .map((s) => s.signal_quality)
            .filter((q): q is number => q !== null);
          const latestSqi = validSqis.length > 0 ? validSqis[validSqis.length - 1] : null;

          return {
            session_key: sessId,
            session_id: sessId,
            measurement_id: null,
            user_id: userId,
            user_email: user?.email ?? null,
            user_name: user?.full_name ?? null,
            user_age: user?.age ?? null,
            user_gender: user?.gender ?? null,
            status,
            timestamp: latestSnap.captured_at,
            mode: latestSnap.mode,
            bpm: latestBpm,
            estimated_systolic: null,
            estimated_diastolic: null,
            bp_source: null,
            hrv_rmssd: null,
            hrv_sdnn: null,
            respiratory_rate: null,
            perfusion_index: null,
            stress_index: null,
            signal_quality: latestSqi ?? 0,
            rhythm_regularity: null,
            duration_seconds: Math.max(10, sortedSnaps.length * 10),
            detected_pulses: 0,
            torch_used: false,
            snapshots: sortedSnaps,
          };
        });

      const sessions = [...activeLiveFromTable, ...activeOrUnfinalizedSessions, ...completedSessions].sort(
        (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
      );

      const liveSessions = liveRows.map((row) => {
        const user = profileMap.get(row.user_id);
        return {
          session_id: row.session_id,
          user_id: row.user_id,
          user_email: user?.email ?? null,
          user_name: user?.full_name ?? null,
          user_age: user?.age ?? null,
          user_gender: user?.gender ?? null,
          mode: row.mode,
          live_bpm: row.live_bpm !== null ? Number(row.live_bpm) : null,
          estimated_systolic: row.estimated_systolic,
          estimated_diastolic: row.estimated_diastolic,
          bp_source: row.bp_source,
          signal_quality: row.signal_quality,
          started_at: row.started_at,
          last_heartbeat_at: row.last_heartbeat_at,
        };
      });

      return json(
        {
          admin_email: auth.email,
          stats: {
            total_users: profiles.length,
            consented_users: profiles.filter((p) => p.terms_accepted).length,
            total_sessions: sessions.length,
            live_sessions: liveSessions.length,
            total_snapshots: snapshots.length,
          },
          users: profiles,
          live_sessions: liveSessions,
          sessions,
        },
        200,
        origin,
      );
    }

    return json({ error: "Not found" }, 404, origin);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Internal error" }, 500, origin);
  }
});
