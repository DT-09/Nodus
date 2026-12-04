import { json, now, id, hash } from "../../_lib/db.js";
import { validShop, verifyShopifyHmac, seal, queueJob, shopifyGraphql } from "../../_lib/shopify.js";
export async function onRequestGet({request,env}) {
 const url=new URL(request.url), p=url.searchParams, shop=validShop(p.get("shop")), state=p.get("state"), code=p.get("code");
 if(!shop||!state||!code||!await verifyShopifyHmac(p,env.SHOPIFY_API_SECRET))return json({error:"Shopify callback signature is invalid."},401);
 const stateHash=await hash(state), record=await env.NODUS_DB.prepare("SELECT user_id,shop_domain,expires_at FROM sales_shopify_oauth_states WHERE state_hash=?").bind(stateHash).first();
 if(!record||record.shop_domain!==shop||record.expires_at<Math.floor(Date.now()/1000))return json({error:"Shopify authorisation expired. Start again from your workspace."},400);
 await env.NODUS_DB.prepare("DELETE FROM sales_shopify_oauth_states WHERE state_hash=?").bind(stateHash).run();
 const tokenResponse=await fetch(`https://${shop}/admin/oauth/access_token`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({client_id:env.SHOPIFY_API_KEY,client_secret:env.SHOPIFY_API_SECRET,code,expiring:1})});
 const token=await tokenResponse.json();
 if(!tokenResponse.ok||!token.access_token||!token.refresh_token)return json({error:"Shopify did not return the required expiring offline credentials."},502);
 const access=await seal(token.access_token,env.TOKEN_ENCRYPTION_KEY), refresh=await seal(token.refresh_token,env.TOKEN_ENCRYPTION_KEY), at=now();
 await env.NODUS_DB.prepare(`INSERT INTO sales_shopify_stores(id,user_id,shop_domain,access_token_ciphertext,access_token_iv,refresh_token_ciphertext,refresh_token_iv,access_token_expires_at,refresh_token_expires_at,scopes,status,created_at,updated_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,'connected',?,?)
 ON CONFLICT(shop_domain) DO UPDATE SET user_id=excluded.user_id,access_token_ciphertext=excluded.access_token_ciphertext,access_token_iv=excluded.access_token_iv,refresh_token_ciphertext=excluded.refresh_token_ciphertext,refresh_token_iv=excluded.refresh_token_iv,access_token_expires_at=excluded.access_token_expires_at,refresh_token_expires_at=excluded.refresh_token_expires_at,scopes=excluded.scopes,status='connected',updated_at=excluded.updated_at`)
 .bind(id(),record.user_id,shop,access.ciphertext,access.iv,refresh.ciphertext,refresh.iv,Math.floor(Date.now()/1000)+Number(token.expires_in||3600),Math.floor(Date.now()/1000)+Number(token.refresh_token_expires_in||7776000),token.scope||"",at,at).run();
 const callbackUrl=new URL("/api/shopify/webhook",env.APP_URL||url.origin).toString();
 const topics=["ORDERS_CREATE","ORDERS_UPDATED","PRODUCTS_UPDATE","APP_UNINSTALLED"];
 const webhookResults=[];
 for(const topic of topics){
  try{
   const result=await shopifyGraphql(shop,token.access_token,`mutation NodusWebhook($topic: WebhookSubscriptionTopic!, $callbackUrl: URL!) { webhookSubscriptionCreate(topic:$topic,webhookSubscription:{callbackUrl:$callbackUrl,format:JSON}) { userErrors { field message } webhookSubscription { id } } }`,{topic,callbackUrl});
   webhookResults.push({topic,created:!!result.webhookSubscriptionCreate?.webhookSubscription?.id,errors:result.webhookSubscriptionCreate?.userErrors||[]});
  }catch(e){webhookResults.push({topic,created:false,error:String(e.message||"Webhook registration failed.").slice(0,180)});}
 }
 await queueJob(env.NODUS_DB,record.user_id,shop,"initial_sync",{reason:"shop_connected",webhooks:webhookResults});
 return Response.redirect(new URL("/workspace.html?shopify=connected",env.APP_URL||url.origin).toString(),302);
}