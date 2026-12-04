import { json, currentUser, now } from "../../_lib/db.js";
export async function onRequestGet({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO agent_policies(tenant_id) VALUES(?)").bind(user.id).run();
 const p=await env.NODUS_DB.prepare("SELECT autonomy_level,allowed_actions,blocked_actions,max_daily_messages,max_daily_discount_percent,require_approval_for_campaigns,require_approval_for_customer_messages,pause_all,updated_at FROM agent_policies WHERE tenant_id=?").bind(user.id).first();
 return json({policy:p});
}
export async function onRequestPut({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON."},400)}
 const autonomy=["recommend","approval_required","bounded_autonomy"].includes(b.autonomy_level)?b.autonomy_level:"recommend";
 const pause=b.pause_all===true?1:0;
 const maxMessages=Math.max(0,Math.min(100,Number(b.max_daily_messages)||0));
 const maxDiscount=Math.max(0,Math.min(50,Number(b.max_daily_discount_percent)||0));
 await env.NODUS_DB.prepare("UPDATE agent_policies SET autonomy_level=?,pause_all=?,max_daily_messages=?,max_daily_discount_percent=?,require_approval_for_campaigns=1,require_approval_for_customer_messages=1,updated_at=? WHERE tenant_id=?").bind(autonomy,pause,maxMessages,maxDiscount,now(),user.id).run();
 return json({ok:true,policy:{autonomy_level:autonomy,pause_all:!!pause,max_daily_messages:maxMessages,max_daily_discount_percent:maxDiscount,require_approval_for_campaigns:true,require_approval_for_customer_messages:true}});
}