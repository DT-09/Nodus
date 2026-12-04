export async function schema(db){
 const q=[
 `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,company TEXT NOT NULL,password_hash TEXT NOT NULL,created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS user_subscriptions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,paypal_subscription_id TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS tenants(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,plan TEXT NOT NULL DEFAULT 'trial',status TEXT NOT NULL DEFAULT 'active',timezone TEXT NOT NULL DEFAULT 'UTC',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS memberships(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,email TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'owner',created_at TEXT NOT NULL,UNIQUE(tenant_id,email))`,
 `CREATE TABLE IF NOT EXISTS agent_policies(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,autonomy_level TEXT NOT NULL DEFAULT 'recommend',allowed_actions TEXT NOT NULL DEFAULT '[]',blocked_actions TEXT NOT NULL DEFAULT '[]',max_daily_messages INTEGER NOT NULL DEFAULT 0,max_daily_discount_percent REAL NOT NULL DEFAULT 0,require_approval_for_campaigns INTEGER NOT NULL DEFAULT 1,require_approval_for_customer_messages INTEGER NOT NULL DEFAULT 1,pause_all INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`
 ];
 for(const s of q)await db.prepare(s).run();
}
export const json=(d,s=200,h={})=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',...h}});
export const id=()=>crypto.randomUUID(),now=()=>new Date().toISOString();
export async function hash(v){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
export async function passwordHash(p,s=crypto.randomUUID()){const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(p),'PBKDF2',false,['deriveBits']);const b=await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(s),iterations:210000,hash:'SHA-256'},k,256);return s+'.'+btoa(String.fromCharCode(...new Uint8Array(b)))}
export async function verifyPassword(p,stored){const [s,v]=stored.split('.');return(await passwordHash(p,s)).split('.')[1]===v}
export function cookie(t,age=1209600){return 'nodus_session='+t+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+age}
export async function currentUser(req,env){const t=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('nodus_session='))?.slice(14);if(!t)return null;return await env.NODUS_DB.prepare("SELECT u.id,u.email,u.company FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(await hash(t),now()).first()||null}
