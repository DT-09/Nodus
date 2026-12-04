import { json, now, id, hash } from "../../_lib/db.js";
export async function onRequestPost({request,env}) {
 const raw=await request.text(), signature=request.headers.get("x-shopify-hmac-sha256")||"", shop=(request.headers.get("x-shopify-shop-domain")||"").toLowerCase(), topic=request.headers.get("x-shopify-topic")||"", webhookId=request.headers.get("x-shopify-webhook-id")||"";
 if(!env.SHOPIFY_API_SECRET||!signature||!shop||!webhookId)return json({error:"Webhook headers missing."},400);
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.SHOPIFY_API_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(raw)), expected=btoa(String.fromCharCode(...new Uint8Array(digest)));
 if(expected.length!==signature.length||![...expected].every((c,i)=>c===signature[i]))return json({error:"Invalid webhook signature."},401);
 const store=await env.NODUS_DB.prepare("SELECT user_id FROM sales_shopify_stores WHERE shop_domain=? AND status='connected'").bind(shop).first();
 if(!store)return json({received:true,ignored:true});
 try{await env.NODUS_DB.prepare("INSERT INTO sales_webhook_receipts(webhook_id,shop_domain,topic,received_at,status) VALUES(?,?,?,?, 'received')").bind(webhookId,shop,topic,now()).run()}catch{return json({received:true,duplicate:true})}
 if(topic==="app/uninstalled"){
  await env.NODUS_DB.prepare("UPDATE sales_shopify_stores SET status='revoked',access_token_ciphertext='',refresh_token_ciphertext='',updated_at=? WHERE shop_domain=?").bind(now(),shop).run();
  await env.NODUS_DB.prepare("UPDATE sales_jobs SET status='cancelled',updated_at=? WHERE shop_domain=? AND status IN ('queued','running')").bind(now(),shop).run();
 } else {
  await env.NODUS_DB.prepare("INSERT INTO sales_jobs(id,user_id,shop_domain,job_type,payload_json,status,attempts,run_after,created_at,updated_at) VALUES(?,?,?,?,?,'queued',0,?,?,?)")
   .bind(id(),store.user_id,shop,"shopify_event",JSON.stringify({topic,webhook_id:webhookId,payload:JSON.parse(raw)}),Math.floor(Date.now()/1000),now(),now()).run();
 }
 return json({received:true});
}