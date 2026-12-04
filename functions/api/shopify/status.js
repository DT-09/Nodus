import { json, currentUser } from "../../_lib/db.js";
export async function onRequestGet({request,env}) {
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 const store=await env.NODUS_DB.prepare("SELECT shop_domain,scopes,status,last_sync_at,created_at FROM sales_shopify_stores WHERE user_id=? ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
 let metrics=null;
 if(store)metrics=await env.NODUS_DB.prepare("SELECT metrics_json,period_start,period_end,synced_at FROM sales_store_metrics WHERE user_id=? AND shop_domain=? ORDER BY synced_at DESC LIMIT 1").bind(user.id,store.shop_domain).first();
 return json({connected:!!store&&store.status==="connected",store:store||null,metrics:metrics?{...JSON.parse(metrics.metrics_json),period_start:metrics.period_start,period_end:metrics.period_end,synced_at:metrics.synced_at}:null});
}