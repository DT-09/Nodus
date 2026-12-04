const COOKIE = "nodus_session";
const DAY = 86400;
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
}
export function randomId() {
  return crypto.randomUUID();
}
export async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
export async function passwordHash(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  return `pbkdf2$310000$${hex(salt)}$${hex(bits)}`;
}
export async function verifyPassword(password, stored) {
  const [scheme, rounds, saltHex, expected] = String(stored || "").split("$");
  if (scheme !== "pbkdf2" || !rounds || !saltHex || !expected) return false;
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map(x => parseInt(x, 16)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: Number(rounds) }, key, 256);
  const actual = [...new Uint8Array(bits)].map(x => x.toString(16).padStart(2, "0")).join("");
  return actual.length === expected.length && [...actual].every((c, i) => c === expected[i]);
}
export function cookieHeader(token, maxAge = 30 * DAY) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export function readCookie(request) {
  const raw = request.headers.get("cookie") || "";
  const item = raw.split(";").map(x => x.trim()).find(x => x.startsWith(COOKIE + "="));
  return item ? decodeURIComponent(item.slice(COOKIE.length + 1)) : null;
}
export async function getSession(request, env) {
  const token = readCookie(request);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.NODUS_DB.prepare("SELECT t.id,t.name,t.email,t.plan,t.status FROM tenant_sessions s JOIN tenants t ON t.id=s.tenant_id WHERE s.token_hash=? AND s.expires_at>? AND t.status='active'").bind(tokenHash, Math.floor(Date.now()/1000)).first();
  if (!row) return null;
  await env.NODUS_DB.prepare("UPDATE tenant_sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE token_hash=?").bind(tokenHash).run();
  return row;
}
export async function createSession(tenantId, env) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2,"0")).join("");
  const expires = Math.floor(Date.now()/1000) + 30 * DAY;
  await env.NODUS_DB.prepare("INSERT INTO tenant_sessions(id,tenant_id,token_hash,expires_at) VALUES(?,?,?,?)").bind(randomId(),tenantId,await sha256(token),expires).run();
  return token;
}
