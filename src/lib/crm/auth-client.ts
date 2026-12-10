/**
 * Browser side of CRM auth: silent token refresh.
 *
 * Tokens live in httpOnly cookies, so JavaScript never sees them. This module
 * only knows WHEN the access token expires (from /api/crm/me or a refresh
 * response) and keeps the session alive:
 *
 * 1. Proactive: refreshes ~60 s before the access token expires, and again
 *    when the tab becomes visible or the network comes back.
 * 2. Reactive: any /api/crm/* request that comes back 401 (or 403 "Session
 *    expired") triggers one refresh and is retried once.
 * 3. One refresh at a time: in this tab (shared promise) and across tabs
 *    (Web Locks + BroadcastChannel). Other tabs reuse the result.
 * 4. Refresh failed (session revoked/expired): every tab goes to the login page.
 */

const CHANNEL = "bhookr-crm-auth";
const LOCK = "bhookr-crm-refresh";
const EXPIRY_KEY = "bhookr_crm_access_exp";
const REFRESH_EARLY_MS = 60_000;

type AuthMessage = { type: "refreshed"; accessExpiresAt: number } | { type: "logged_out" };

let accessExpiresAt = 0; // unix seconds
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<boolean> | null = null;
let channel: BroadcastChannel | null = null;
let installed = false;
let originalFetch: typeof fetch | null = null;

function post(msg: AuthMessage) {
  try {
    channel?.postMessage(msg);
  } catch {
    // ignore
  }
}

function readSharedExpiry(): number {
  try {
    return Number(localStorage.getItem(EXPIRY_KEY) || 0);
  } catch {
    return 0;
  }
}

function writeSharedExpiry(exp: number) {
  try {
    localStorage.setItem(EXPIRY_KEY, String(exp));
  } catch {
    // ignore
  }
}

function goToLogin() {
  if (typeof window === "undefined") return;
  if (window.location.pathname === "/crm") return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.replace(`/crm?expired=1&next=${next}`);
}

/** Called after login, after a refresh, and with the expiry from /api/crm/me. */
export function setAccessExpiry(exp: number | null | undefined) {
  if (!exp) return;
  accessExpiresAt = exp;
  writeSharedExpiry(exp);
  schedule();
}

function schedule() {
  if (timer) clearTimeout(timer);
  if (!accessExpiresAt) return;
  const wait = Math.max(5_000, accessExpiresAt * 1000 - Date.now() - REFRESH_EARLY_MS);
  timer = setTimeout(() => void refreshSession(), wait);
}

async function doRefresh(): Promise<boolean> {
  // Another tab may have refreshed while we waited for the lock.
  const shared = readSharedExpiry();
  if (shared * 1000 - Date.now() > REFRESH_EARLY_MS * 2) {
    accessExpiresAt = shared;
    schedule();
    return true;
  }

  const f = originalFetch ?? fetch;
  try {
    const res = await f("/api/crm/auth/refresh", { method: "POST", credentials: "include", cache: "no-store" });
    if (res.ok) {
      const body = await res.json().catch(() => ({}));
      if (body.accessExpiresAt) {
        setAccessExpiry(body.accessExpiresAt);
        post({ type: "refreshed", accessExpiresAt: body.accessExpiresAt });
      }
      return true;
    }
    if (res.status === 401) {
      post({ type: "logged_out" });
      goToLogin();
      return false;
    }
    return false; // server error: keep the session, try again later
  } catch {
    return false; // offline: try again when back online
  }
}

/** Refreshes the session once, however many callers ask at the same time. */
export function refreshSession(): Promise<boolean> {
  if (inFlight) return inFlight;
  const run = async () => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks ? locks.request(LOCK, () => doRefresh()) : doRefresh();
  };
  inFlight = run().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

function isCrmApi(input: RequestInfo | URL): boolean {
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, window.location.href);
    return (
      url.origin === window.location.origin &&
      url.pathname.startsWith("/api/crm/") &&
      !url.pathname.startsWith("/api/crm/auth/")
    );
  } catch {
    return false;
  }
}

async function isExpiredResponse(res: Response): Promise<boolean> {
  if (res.status === 401) return true;
  if (res.status !== 403) return false;
  const body = await res.clone().json().catch(() => null);
  return body?.error === "Session expired";
}

/**
 * Installs the silent-refresh behaviour once per page. Returns a cleanup.
 * Wraps window.fetch for /api/crm/* only; other requests are untouched.
 */
export function installSilentRefresh(): () => void {
  if (typeof window === "undefined" || installed) return () => {};
  installed = true;
  originalFetch = window.fetch.bind(window);
  const base = originalFetch;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!isCrmApi(input)) return base(input, init);
    // A Request body can only be read once; keep a copy for the retry.
    const retryInput = input instanceof Request ? input.clone() : input;
    const res = await base(input, init);
    if (!(await isExpiredResponse(res))) return res;
    const ok = await refreshSession();
    return ok ? base(retryInput, init) : res;
  };

  try {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (e: MessageEvent<AuthMessage>) => {
      if (e.data?.type === "refreshed") {
        accessExpiresAt = e.data.accessExpiresAt;
        schedule();
      } else if (e.data?.type === "logged_out") {
        goToLogin();
      }
    };
  } catch {
    channel = null;
  }

  const onWake = () => {
    if (document.visibilityState !== "visible" || !accessExpiresAt) return;
    if (accessExpiresAt * 1000 - Date.now() < REFRESH_EARLY_MS) void refreshSession();
    else schedule(); // timers are throttled in background tabs; re-arm
  };
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("online", onWake);
  window.addEventListener("focus", onWake);

  return () => {
    if (originalFetch) window.fetch = originalFetch;
    document.removeEventListener("visibilitychange", onWake);
    window.removeEventListener("online", onWake);
    window.removeEventListener("focus", onWake);
    if (timer) clearTimeout(timer);
    channel?.close();
    channel = null;
    installed = false;
  };
}

/** Signs out this device (revokes the refresh token server-side) and tells other tabs. */
export async function signOutCrm(): Promise<void> {
  const f = originalFetch ?? fetch;
  try {
    await f("/api/crm/auth/logout", { method: "POST", credentials: "include" });
  } catch {
    // cookies are cleared server-side; nothing else to do offline
  }
  if (timer) clearTimeout(timer);
  accessExpiresAt = 0;
  try {
    localStorage.removeItem(EXPIRY_KEY);
  } catch {
    // ignore
  }
  post({ type: "logged_out" });
}
