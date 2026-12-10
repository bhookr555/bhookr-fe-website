/**
 * CRM auth tokens (JWT, HS256). Edge-safe: used by middleware and API routes.
 *
 *   access  token: 15 min, cookie crm_access_token (path /), { sub, role, sid, typ: "access" }
 *   refresh token: 7 days, cookie crm_refresh_token (path /api/crm/auth), { sub, sid, jti, typ: "refresh" }
 *
 * Signing keys: CRM_ACCESS_TOKEN_SECRET and CRM_REFRESH_TOKEN_SECRET (32+ chars
 * each, different values). In production a missing secret is an error: there
 * is no built-in fallback key. Local development without them uses a dev-only
 * key and logs a warning.
 */
import { SignJWT, jwtVerify, type JWTPayload } from "jose";

export const ACCESS_COOKIE = "crm_access_token";
export const REFRESH_COOKIE = "crm_refresh_token";
export const REFRESH_COOKIE_PATH = "/api/crm/auth";

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 7 * 24 * 60 * 60;
export const SESSION_MAX_SEC = 30 * 24 * 60 * 60;

const ISSUER = "bhookr-crm";
const DEV_ONLY_SECRET = "bhookr-crm-local-development-only-secret";

const keyCache = new Map<string, Uint8Array>();

async function devKey(kind: "access" | "refresh"): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(DEV_ONLY_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`bhookr-crm:${kind}-token:dev`)));
}

async function signingKey(kind: "access" | "refresh"): Promise<Uint8Array> {
  const hit = keyCache.get(kind);
  if (hit) return hit;

  const name = kind === "access" ? "CRM_ACCESS_TOKEN_SECRET" : "CRM_REFRESH_TOKEN_SECRET";
  const secret = kind === "access" ? process.env.CRM_ACCESS_TOKEN_SECRET : process.env.CRM_REFRESH_TOKEN_SECRET;
  let key: Uint8Array;
  if (secret && secret.length >= 32) {
    key = new TextEncoder().encode(secret);
  } else if (process.env.NODE_ENV === "production") {
    throw new Error(`${name} (32+ chars) is not set. CRM sign-in is disabled until it is configured.`);
  } else {
    console.warn(`[crm auth] ${name} is not set; using a local development key.`);
    key = await devKey(kind);
  }
  keyCache.set(kind, key);
  return key;
}

export interface AccessClaims {
  email: string;
  role: string;
  sid: string;
  exp: number;
}

export interface RefreshClaims {
  email: string;
  sid: string;
  jti: string;
  exp: number;
}

export async function signAccessToken(c: { email: string; role: string; sid: string }): Promise<{ token: string; exp: number }> {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TTL_SEC;
  const token = await new SignJWT({ role: c.role, sid: c.sid, typ: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(c.email)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(await signingKey("access"));
  return { token, exp };
}

/** exp is capped at the session's absolute end. */
export async function signRefreshToken(c: { email: string; sid: string; jti: string; sessionEndsAt: number }): Promise<{ token: string; exp: number }> {
  const exp = Math.min(Math.floor(Date.now() / 1000) + REFRESH_TTL_SEC, c.sessionEndsAt);
  const token = await new SignJWT({ sid: c.sid, typ: "refresh" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(c.email)
    .setIssuer(ISSUER)
    .setJti(c.jti)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(await signingKey("refresh"));
  return { token, exp };
}

async function verify(token: string, kind: "access" | "refresh"): Promise<JWTPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, await signingKey(kind), { issuer: ISSUER, algorithms: ["HS256"] });
    return payload.typ === kind ? payload : null;
  } catch {
    return null;
  }
}

export async function verifyAccessToken(token: string | undefined): Promise<AccessClaims | null> {
  const p = await verify(token ?? "", "access");
  if (!p || typeof p.sub !== "string" || typeof p.role !== "string" || typeof p.sid !== "string" || !p.exp) return null;
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(p.role)) return null;
  return { email: p.sub, role: p.role, sid: p.sid, exp: p.exp };
}

export async function verifyRefreshToken(token: string | undefined): Promise<RefreshClaims | null> {
  const p = await verify(token ?? "", "refresh");
  if (!p || typeof p.sub !== "string" || typeof p.sid !== "string" || typeof p.jti !== "string" || !p.exp) return null;
  return { email: p.sub, sid: p.sid, jti: p.jti, exp: p.exp };
}
