import { json, currentUser } from "../../_lib/db.js";
export async function onRequestGet({request,env}) {
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 const store=await env.NODUS_DB.prepare("SELECT shop_domain,scopes,status,last_sync_at,created_at FROM sales_shopify_stores WHERE user_id=? ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
 return json({connected:!!store&&store.status==="connected",store:store||null});
}