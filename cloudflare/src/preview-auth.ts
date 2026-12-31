/* Standalone Cloudflare preview identity. No Supabase, no password hashes,
 * no client-supplied owners. Google OIDC authorization code + PKCE. Only
 * explicitly allowlisted pseudonymous subjects can enter this preview. */
import type { D1DatabasePort } from "./lot-store";

export interface PreviewEnv {
  DB?: D1DatabasePort;
  SABAHLOT_PREVIEW_ENABLED?: string;
  SABAHLOT_PREVIEW_ORIGIN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  // Comma-separated SHA-256 base64url owner IDs (cf:...), never emails.
  PREVIEW_ALLOWED_OWNER_IDS?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}
export interface PreviewConfig {
  db: D1DatabasePort; origin: string; clientId: string; clientSecret: string;
  allow: Set<string>; siteKey: string; turnstileSecret: string;
}
const SESSION = "__Host-sl-preview";
const HANDSHAKE = "__Host-sl-oauth";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const JWT_PART = /^[A-Za-z0-9_-]+$/;
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const HANDSHAKE_TTL = 600;
const SESSION_TTL = 60 * 60 * 8;
const textEncoder = new TextEncoder();
const nowSeconds = () => Math.floor(Date.now() / 1000);
const callback = (origin: string) => `${origin}/api/v1/auth/callback`;

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!JWT_PART.test(value)) throw new Error("invalid_token");
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
}
export async function hashValue(value: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", textEncoder.encode(value))));
}
function token(): string { return toBase64Url(crypto.getRandomValues(new Uint8Array(32))); }
export async function ownerFromSubject(subject: string): Promise<string> { return `cf:${await hashValue(`https://accounts.google.com|${subject}`)}`; }

export function previewConfig(env: PreviewEnv, request: Request): PreviewConfig | null {
  if (env.SABAHLOT_PREVIEW_ENABLED !== "isolated" || !env.DB || !env.SABAHLOT_PREVIEW_ORIGIN || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY) return null;
  try {
    const url = new URL(env.SABAHLOT_PREVIEW_ORIGIN);
    // Never enable on custom Production domain or an arbitrary origin. An
    // explicitly configured isolated Pages preview hostname is mandatory.
    if (url.protocol !== "https:" || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pages\.dev$/.test(url.hostname) || url.port || url.origin !== env.SABAHLOT_PREVIEW_ORIGIN || new URL(request.url).origin !== url.origin) return null;
    const allow = new Set((env.PREVIEW_ALLOWED_OWNER_IDS || "").split(",").map(x => x.trim()).filter(x => /^cf:[A-Za-z0-9_-]{43}$/.test(x)));
    if (!allow.size) return null;
    return { db: env.DB, origin: url.origin, clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, allow, siteKey: env.TURNSTILE_SITE_KEY, turnstileSecret: env.TURNSTILE_SECRET_KEY };
  } catch { return null; }
}
export function cookieValue(request: Request, name: string): string | null {
  const values = (request.headers.get("Cookie") || "").split(";").map(v => v.trim()).filter(v => v.startsWith(`${name}=`)).map(v => v.slice(name.length + 1));
  return values.length === 1 && TOKEN_PATTERN.test(values[0]) ? values[0] : null;
}
function cookie(name: string, value: string, maxAge: number): string { return `${name}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`; }
export function clearSessionCookie(): string { return cookie(SESSION, "", 0); }
export function clearHandshakeCookie(): string { return cookie(HANDSHAKE, "", 0); }
export function safeHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return headers;
}
export function jsonResponse(status: number, data: unknown, extra?: HeadersInit): Response {
  const headers = safeHeaders(extra); headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers });
}
export function safeRedirect(location: string, cookies: string[] = []): Response {
  const headers = safeHeaders({ Location: location }); for (const item of cookies) headers.append("Set-Cookie", item);
  return new Response(null, { status: 303, headers });
}

/** No user identity is derived from a failed session lookup. */
export async function verifiedSession(request: Request, config: PreviewConfig): Promise<{owner: string; scope: string} | null> {
  const value = cookieValue(request, SESSION); if (!value) return null;
  const row = await config.db.prepare("SELECT owner_id FROM preview_sessions WHERE token_hash=? AND expires_at>?").bind(await hashValue(value), nowSeconds()).first<{ owner_id: string }>();
  return row && config.allow.has(row.owner_id) ? {owner: row.owner_id, scope: await hashValue("scope:" + value)} : null;
}
export async function logout(request: Request, config: PreviewConfig): Promise<Response> {
  const value = cookieValue(request, SESSION);
  if (value) await config.db.prepare("DELETE FROM preview_sessions WHERE token_hash=? RETURNING token_hash").bind(await hashValue(value)).first();
  return jsonResponse(200, { ok: true }, { "Set-Cookie": clearSessionCookie() });
}

/** Turnstile verification occurs before database writes to avoid unauthenticated
 * callers filling D1 with OAuth attempts. Hostname and action must match. */
export async function startAuth(config: PreviewConfig, turnstileToken: string, transport: typeof fetch = fetch): Promise<Response> {
  if (!turnstileToken || turnstileToken.length > 2048) return jsonResponse(400, { error: "invalid_challenge" });
  const proof = await transport(TURNSTILE_URL, { method: "POST", body: new URLSearchParams({ secret: config.turnstileSecret, response: turnstileToken }), redirect: "error" });
  if (!proof.ok) return jsonResponse(403, { error: "invalid_challenge" });
  const verification = await proof.json() as { success?: boolean; hostname?: string; action?: string };
  if (!verification.success || verification.hostname !== new URL(config.origin).hostname || verification.action !== "sabahlot_preview_login") return jsonResponse(403, { error: "invalid_challenge" });
  const state = token(), browser = token(), verifier = token(), nonce = token(), now = nowSeconds();
  // Bounded expiry maintenance; no full-table purge on each login.
  await config.db.prepare("DELETE FROM preview_oauth_attempts WHERE state_hash IN (SELECT state_hash FROM preview_oauth_attempts WHERE expires_at<=? LIMIT 100) RETURNING state_hash").bind(now).all();
  await config.db.prepare("DELETE FROM preview_sessions WHERE token_hash IN (SELECT token_hash FROM preview_sessions WHERE expires_at<=? LIMIT 100) RETURNING token_hash").bind(now).all();
  const inserted = await config.db.prepare("INSERT INTO preview_oauth_attempts(state_hash,browser_hash,verifier,nonce,expires_at) VALUES(?,?,?,?,?) RETURNING state_hash").bind(await hashValue(state), await hashValue(browser), verifier, nonce, now + HANDSHAKE_TTL).first();
  if (!inserted) throw new Error("handshake_unavailable");
  const authorization = new URL(AUTH_URL);
  authorization.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: callback(config.origin), response_type: "code", scope: "openid", state, nonce, code_challenge: await hashValue(verifier), code_challenge_method: "S256", prompt: "select_account" }).toString();
  return jsonResponse(200, { authorizationUrl: authorization.toString() }, { "Set-Cookie": cookie(HANDSHAKE, browser, HANDSHAKE_TTL) });
}

/** Verify signature first, then issuer, audience, authorized party, lifetime,
 * nonce and stable subject. Never accept an unsigned JWT or token role claim. */
export async function verifyGoogleIdToken(idToken: string, clientId: string, nonce: string, jwks: JsonWebKey[], currentTime = nowSeconds()): Promise<string> {
  if (idToken.length > 12000) throw new Error("invalid_token");
  const parts = idToken.split("."); if (parts.length !== 3) throw new Error("invalid_token");
  const decode = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part))) as Record<string, unknown>;
  const header = decode(parts[0]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 200 || (header.typ !== undefined && header.typ !== "JWT") || header.crit !== undefined) throw new Error("invalid_token");
  const keys = jwks.filter(key => (key as JsonWebKey & { kid?: string }).kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
  if (keys.length !== 1) throw new Error("invalid_token");
  const key = await crypto.subtle.importKey("jwk", keys[0], { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, fromBase64Url(parts[2]), textEncoder.encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error("invalid_token");
  const claims = decode(parts[1]);
  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") throw new Error("invalid_token");
  const aud = claims.aud;
  // Only our exact client ID is accepted. No multi-audience delegation in preview.
  if (!(aud === clientId || (Array.isArray(aud) && aud.length === 1 && aud[0] === clientId)) || (claims.azp !== undefined && claims.azp !== clientId)) throw new Error("invalid_token");
  if (typeof claims.exp !== "number" || !Number.isSafeInteger(claims.exp) || claims.exp <= currentTime || claims.exp > currentTime + 7200 || typeof claims.iat !== "number" || !Number.isSafeInteger(claims.iat) || claims.iat > currentTime + 60 || claims.iat < currentTime - 600 || claims.iat >= claims.exp || (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > currentTime))) throw new Error("invalid_token");
  if (claims.nonce !== nonce || typeof claims.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(claims.sub)) throw new Error("invalid_token");
  return ownerFromSubject(claims.sub);
}

export async function finishAuth(request: Request, config: PreviewConfig, transport: typeof fetch = fetch): Promise<Response> {
  const failure = () => safeRedirect(`${config.origin}/local-first/?auth=unavailable`, [clearHandshakeCookie()]);
  const url = new URL(request.url);
  const state = url.searchParams.get("state"), code = url.searchParams.get("code"), browser = cookieValue(request, HANDSHAKE);
  if (!state || !TOKEN_PATTERN.test(state) || !code || code.length > 2048 || !browser || url.searchParams.getAll("state").length !== 1 || url.searchParams.getAll("code").length !== 1) return failure();
  // Atomic consume. Wrong browser, stale state or replay cannot consume a valid attempt.
  const attempt = await config.db.prepare("DELETE FROM preview_oauth_attempts WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING verifier,nonce").bind(await hashValue(state), await hashValue(browser), nowSeconds()).first<{ verifier: string; nonce: string }>();
  if (!attempt) return failure();
  try {
    const exchanged = await transport(TOKEN_URL, { method: "POST", body: new URLSearchParams({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: callback(config.origin), grant_type: "authorization_code", code_verifier: attempt.verifier }), redirect: "error" });
    if (!exchanged.ok) return failure();
    const received = await exchanged.json() as { id_token?: unknown };
    if (typeof received.id_token !== "string") return failure();
    const response = await transport(JWKS_URL, { redirect: "error" }); if (!response.ok) return failure();
    const jwks = await response.json() as { keys?: JsonWebKey[] }; if (!Array.isArray(jwks.keys) || jwks.keys.length > 20) return failure();
    const ownerId = await verifyGoogleIdToken(received.id_token, config.clientId, attempt.nonce, jwks.keys);
    if (!config.allow.has(ownerId)) return failure();
    const previous = cookieValue(request, SESSION);
    if (previous) await config.db.prepare("DELETE FROM preview_sessions WHERE token_hash=? RETURNING token_hash").bind(await hashValue(previous)).first();
    const value = token();
    if (!await config.db.prepare("INSERT INTO preview_sessions(token_hash,owner_id,expires_at) VALUES(?,?,?) RETURNING token_hash").bind(await hashValue(value), ownerId, nowSeconds() + SESSION_TTL).first()) return failure();
    return safeRedirect(`${config.origin}/local-first/`, [clearHandshakeCookie(), cookie(SESSION, value, SESSION_TTL)]);
  } catch { return failure(); }
}
