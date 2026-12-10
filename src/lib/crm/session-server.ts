/**
 * Server-only: CRM login sessions (crm_sessions) and auth cookies.
 *
 * - createSession: after a successful sign-in, stores a session and sets both cookies.
 * - rotateSession: the refresh step. Verifies the refresh token, checks the
 *   session is live and the person still has CRM access, then issues a new
 *   access token AND a new refresh token (rotation). An old refresh token
 *   presented again revokes the whole session (reuse detection), except within
 *   a short grace window so two tabs refreshing at once don't log you out.
 * - revokeSession / revokeSessionsFor: logout, deactivation, password reset.
 */
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import logger from "@/lib/logger";
import { lookupCrmRole } from "@/lib/crm/role-lookup";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SEC,
  REFRESH_COOKIE,
  REFRESH_COOKIE_PATH,
  SESSION_MAX_SEC,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "@/lib/crm/tokens";

/** Two tabs may refresh at the same moment; the loser presents the just-replaced token. */
const ROTATION_GRACE_MS = 30_000;

const secure = process.env.NODE_ENV === "production";

const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const newJti = () => crypto.randomBytes(24).toString("base64url");

export interface IssuedSession {
  sid: string;
  role: string;
  accessExpiresAt: number; // unix seconds
}

function clientInfo(req: NextRequest) {
  return {
    user_agent: (req.headers.get("user-agent") || "").slice(0, 300) || null,
    ip: (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || null,
  };
}

export function setAccessCookie(res: NextResponse, token: string) {
  res.cookies.set(ACCESS_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: ACCESS_TTL_SEC });
}

function setRefreshCookie(res: NextResponse, token: string, exp: number) {
  res.cookies.set(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: REFRESH_COOKIE_PATH,
    maxAge: Math.max(0, exp - Math.floor(Date.now() / 1000)),
  });
}

/** Clears crm_access_token and crm_refresh_token (and older CRM cookie names). */
export function clearAuthCookies(res: NextResponse) {
  res.cookies.set(ACCESS_COOKIE, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, "", { httpOnly: true, secure, sameSite: "strict", path: REFRESH_COOKIE_PATH, maxAge: 0 });
  // Older CRM cookie names, so nothing stale is left behind.
  res.cookies.set("bhookr_crm_role", "", { path: "/", maxAge: 0 });
  res.cookies.set("crm_at", "", { path: "/", maxAge: 0 });
  res.cookies.set("crm_rt", "", { path: REFRESH_COOKIE_PATH, maxAge: 0 });
}

/** Creates a session for a signed-in staff member and puts both cookies on `res`. */
export async function createSession(
  req: NextRequest,
  res: NextResponse,
  who: { email: string; role: string }
): Promise<IssuedSession> {
  const email = who.email.trim().toLowerCase();
  const jti = newJti();
  const endsAt = Math.floor(Date.now() / 1000) + SESSION_MAX_SEC;

  const { data, error } = await supabaseAdmin
    .from("crm_sessions")
    .insert({
      email,
      role: who.role,
      current_jti_hash: sha256(jti),
      expires_at: new Date(endsAt * 1000).toISOString(),
      ...clientInfo(req),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not start a session: ${error?.message ?? "no row"}`);

  const sid = String(data.id);
  const access = await signAccessToken({ email, role: who.role, sid });
  const refresh = await signRefreshToken({ email, sid, jti, sessionEndsAt: endsAt });
  setAccessCookie(res, access.token);
  setRefreshCookie(res, refresh.token, refresh.exp);

  void supabaseAdmin.from("crm_users").update({ last_login: new Date().toISOString() }).eq("email", email);
  return { sid, role: who.role, accessExpiresAt: access.exp };
}

export type RotateResult =
  | { ok: true; session: IssuedSession; rotated: boolean }
  | { ok: false; reason: "missing" | "invalid" | "expired" | "revoked" | "reuse_detected" | "no_access" };

/** The refresh step. On success new cookies are on `res`. */
export async function rotateSession(req: NextRequest, res: NextResponse): Promise<RotateResult> {
  const raw = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!raw) return { ok: false, reason: "missing" };
  const claims = await verifyRefreshToken(raw);
  if (!claims) return { ok: false, reason: "invalid" };

  const { data: s } = await supabaseAdmin
    .from("crm_sessions")
    .select("id, email, current_jti_hash, previous_jti_hash, rotated_at, expires_at, revoked_at")
    .eq("id", claims.sid)
    .maybeSingle();
  if (!s || s.email !== claims.email) return { ok: false, reason: "invalid" };
  if (s.revoked_at) return { ok: false, reason: "revoked" };
  if (Date.parse(s.expires_at) <= Date.now()) return { ok: false, reason: "expired" };

  const presented = sha256(claims.jti);
  const isCurrent = presented === s.current_jti_hash;
  const isJustReplaced =
    presented === s.previous_jti_hash && s.rotated_at && Date.now() - Date.parse(s.rotated_at) < ROTATION_GRACE_MS;

  if (!isCurrent && !isJustReplaced) {
    // An old refresh token came back: someone has a copy. End the session everywhere.
    await revokeSession(s.id, "reuse_detected");
    logger.warn(`CRM refresh token reuse detected for ${s.email} (session ${s.id}); session revoked`);
    return { ok: false, reason: "reuse_detected" };
  }

  // Role and access are re-checked on every refresh (deactivated / removed / role changed).
  const role = await lookupCrmRole("", s.email);
  if (!role) {
    await revokeSession(s.id, "no_access");
    return { ok: false, reason: "no_access" };
  }

  const access = await signAccessToken({ email: s.email, role, sid: s.id });
  setAccessCookie(res, access.token);

  if (isJustReplaced) {
    // The other tab already rotated; its response set the new refresh cookie in this browser.
    return { ok: true, session: { sid: s.id, role, accessExpiresAt: access.exp }, rotated: false };
  }

  const jti = newJti();
  const endsAt = Math.floor(Date.parse(s.expires_at) / 1000);
  const refresh = await signRefreshToken({ email: s.email, sid: s.id, jti, sessionEndsAt: endsAt });
  const now = new Date().toISOString();
  const { data: updated } = await supabaseAdmin
    .from("crm_sessions")
    .update({
      current_jti_hash: sha256(jti),
      previous_jti_hash: s.current_jti_hash,
      rotated_at: now,
      last_used_at: now,
      role,
    })
    .eq("id", s.id)
    .eq("current_jti_hash", s.current_jti_hash) // lost a race with another tab: keep theirs
    .select("id")
    .maybeSingle();

  if (updated) setRefreshCookie(res, refresh.token, refresh.exp);
  return { ok: true, session: { sid: s.id, role, accessExpiresAt: access.exp }, rotated: Boolean(updated) };
}

export async function revokeSession(sid: string, reason: string) {
  await supabaseAdmin
    .from("crm_sessions")
    .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
    .eq("id", sid)
    .is("revoked_at", null);
}

/** Signs a person out everywhere (optionally keeping one session, e.g. the one changing its password). */
export async function revokeSessionsFor(email: string, reason: string, exceptSid?: string) {
  let q = supabaseAdmin
    .from("crm_sessions")
    .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
    .eq("email", email.trim().toLowerCase())
    .is("revoked_at", null);
  if (exceptSid) q = q.neq("id", exceptSid);
  const { error } = await q;
  if (error) logger.warn(`Could not revoke CRM sessions for ${email}: ${error.message}`);
}

/** Session id from a request's refresh cookie (for logout), without rotating. */
export async function sessionIdFromRequest(req: NextRequest): Promise<string | null> {
  const claims = await verifyRefreshToken(req.cookies.get(REFRESH_COOKIE)?.value);
  return claims?.sid ?? null;
}

/** Copies the cookies set on `from` (e.g. by rotateSession) onto the final response. */
export function withCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const c of from.cookies.getAll()) to.cookies.set(c);
  return to;
}
