import { hash } from "./db.js";
const enc = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function cryptoKey(secret) {
  if (!secret) throw new Error("TOKEN_ENCRYPTION_KEY is not configured.");
  const raw = /^[0-9a-f]{64}$/i.test(secret) ? Uint8Array.from(secret.match(/.{2}/g),x=>parseInt(x,16)) : decSafe(secret);
  const keyBytes = raw.length===32 ? raw : new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(secret)));
  return crypto.subtle.importKey("raw",keyBytes,{name:"AES-GCM"},false,["encrypt","decrypt"]);
}
function decSafe(s){try{return dec(s)}catch{return new TextEncoder().encode(s)}}
export async function seal(value,secret) {
  const iv=crypto.getRandomValues(new Uint8Array(12)), key=await cryptoKey(secret);
  const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(value));
  return {ciphertext:enc(ciphertext),iv:enc(iv)};
}
export async function unseal(ciphertext,iv,secret) {
  const key=await cryptoKey(secret), clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:dec(iv)},key,dec(ciphertext));
  return new TextDecoder().decode(clear);
}
export function validShop(value) {
  const shop=String(value||"").trim().toLowerCase();
  const parts=shop.split(".");
  if(parts.length!==3||parts[1]!=="myshopify"||parts[2]!=="com")return null;
  const label=parts[0];
  if(!label||label.length>63||label.startsWith("-")||label.endsWith("-"))return null;
  for(const ch of label)if(!((ch>="a"&&ch<="z")||(ch>="0"&&ch<="9")||ch==="-"))return null;
  return shop;
}
export async function verifyShopifyHmac(params,secret) {
  const supplied=params.get("hmac"); if(!supplied||!secret)return false;
  const message=[...params.entries()].filter(([k])=>k!=="hmac"&&k!=="signature").sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join("&");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const digest=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message));
  const expected=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
  if(expected.length!==supplied.length)return false;
  let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^supplied.charCodeAt(i);
  return diff===0;
}
export async function shopifyGraphql(shop,token,query,variables={}) {
  const version="2026-10";
  const response=await fetch(`https://${shop}/admin/api/${version}/graphql.json`,{method:"POST",headers:{"content-type":"application/json","X-Shopify-Access-Token":token},body:JSON.stringify({query,variables})});
  const payload=await response.json();
  if(!response.ok||payload.errors?.length)throw new Error("Shopify GraphQL request failed: "+JSON.stringify(payload.errors||payload).slice(0,500));
  return payload.data;
}
export async function queueJob(db,userId,shop,type,payload={}) {
  const id=crypto.randomUUID(), now=Math.floor(Date.now()/1000);
  await db.prepare("INSERT INTO sales_jobs(id,user_id,shop_domain,job_type,payload_json,status,attempts,run_after,created_at,updated_at) VALUES(?,?,?,?,?,'queued',0,?,?,?)")
    .bind(id,userId,shop,type,JSON.stringify(payload),now,new Date().toISOString(),new Date().toISOString()).run();
  return id;
}
export { hash };

export async function getStoreToken(db,store,env) {
  const nowSeconds=Math.floor(Date.now()/1000);
  if(store.access_token_expires_at>nowSeconds+300)return unseal(store.access_token_ciphertext,store.access_token_iv,env.TOKEN_ENCRYPTION_KEY);
  const refresh=await unseal(store.refresh_token_ciphertext,store.refresh_token_iv,env.TOKEN_ENCRYPTION_KEY);
  const response=await fetch(`https://${store.shop_domain}/admin/oauth/access_token`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({client_id:env.SHOPIFY_API_KEY,client_secret:env.SHOPIFY_API_SECRET,grant_type:"refresh_token",refresh_token:refresh})});
  const token=await response.json();
  if(!response.ok||!token.access_token||!token.refresh_token){
    await db.prepare("UPDATE sales_shopify_stores SET status='expired',updated_at=? WHERE id=?").bind(new Date().toISOString(),store.id).run();
    throw new Error("Shopify access could not be refreshed. Reconnect the store.");
  }
  const access=await seal(token.access_token,env.TOKEN_ENCRYPTION_KEY), nextRefresh=await seal(token.refresh_token,env.TOKEN_ENCRYPTION_KEY), at=new Date().toISOString();
  await db.prepare("UPDATE sales_shopify_stores SET access_token_ciphertext=?,access_token_iv=?,refresh_token_ciphertext=?,refresh_token_iv=?,access_token_expires_at=?,refresh_token_expires_at=?,updated_at=? WHERE id=?")
    .bind(access.ciphertext,access.iv,nextRefresh.ciphertext,nextRefresh.iv,nowSeconds+Number(token.expires_in||3600),nowSeconds+Number(token.refresh_token_expires_in||7776000),at,store.id).run();
  return token.access_token;
}
