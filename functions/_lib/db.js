export async function schema(db) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, company TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`,
    `CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', context TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'new', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`,
    `CREATE TABLE IF NOT EXISTS agent_runs (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, lead_id TEXT NOT NULL, status TEXT NOT NULL, input TEXT NOT NULL, output TEXT, model TEXT, error TEXT, created_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(lead_id) REFERENCES leads(id) ON DELETE CASCADE)`,
    `CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, lead_id TEXT NOT NULL, title TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL DEFAULT 'open', source_run_id TEXT, created_at TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`,
    `CREATE TABLE IF NOT EXISTS access_requests (id TEXT PRIMARY KEY, email TEXT NOT NULL, company TEXT NOT NULL, description TEXT NOT NULL, created_at TEXT NOT NULL)`
  ];
  for (const sql of statements) await db.prepare(sql).run();
}
export const json = (data, status=200, headers={}) => new Response(JSON.stringify(data), {status,headers:{"content-type":"application/json; charset=utf-8",...headers}});
export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export async function hash(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export async function passwordHash(password, salt=crypto.randomUUID()) {
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:210000,hash:"SHA-256"},key,256);
  return salt+"."+btoa(String.fromCharCode(...new Uint8Array(bits)));
}
export async function verifyPassword(password, stored) {
  const [salt, expected] = stored.split(".");
  const actual = (await passwordHash(password,salt)).split(".")[1];
  return actual === expected;
}
export async function currentUser(request, env) {
  const token = (request.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("nodus_session="))?.slice(14);
  if (!token) return null;
  const tokenHash = await hash(token);
  const row = await env.NODUS_DB.prepare("SELECT users.id, users.email, users.company FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?").bind(tokenHash,now()).first();
  return row || null;
}
export function cookie(token, maxAge=60*60*24*14) {
  return `nodus_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
export async function requireUser(request,env) {
  const user=await currentUser(request,env);
  return user;
}