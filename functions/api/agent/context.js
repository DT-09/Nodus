import {json,currentUser,now,id} from "../../_lib/db.js";
import {validateMerchantContext} from "../../_lib/agent-engine.js";
async function ensureTenant(env,user){await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();}
export async function onRequestGet({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);await ensureTenant(env,user);
 const [p,preferences,feedback]=await Promise.all([env.NODUS_DB.prepare("SELECT * FROM merchant_profiles WHERE tenant_id=?").bind(user.id).first(),env.NODUS_DB.prepare("SELECT preference_key,preference_value_json,source,confidence,updated_at FROM merchant_preferences WHERE tenant_id=? AND status='active' ORDER BY preference_key").bind(user.id).all(),env.NODUS_DB.prepare("SELECT id,feedback_type,target_type,target_id,rating,message,disposition,created_at FROM merchant_feedback WHERE tenant_id=? ORDER BY created_at DESC LIMIT 10").bind(user.id).all()]);
 return json({profile:p?{...p,secondary_objectives:JSON.parse(p.secondary_objectives_json||"[]"),constraints:JSON.parse(p.constraints_json||"{}")}:null,preferences:(preferences.results||[]).map(x=>({...x,value:JSON.parse(x.preference_value_json)})),recent_feedback:feedback.results||[]});
}
export async function onRequestPut({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);await ensureTenant(env,user);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON."},400)}const p=validateMerchantContext(b),at=now();
 await env.NODUS_DB.prepare("INSERT INTO merchant_profiles(tenant_id,business_name,business_model,primary_objective,secondary_objectives_json,constraints_json,brand_guidelines,timezone,currency,context_version,updated_at) VALUES(?,?,?,?,?,?,?,?,?,1,?) ON CONFLICT(tenant_id) DO UPDATE SET business_name=excluded.business_name,business_model=excluded.business_model,primary_objective=excluded.primary_objective,secondary_objectives_json=excluded.secondary_objectives_json,constraints_json=excluded.constraints_json,brand_guidelines=excluded.brand_guidelines,timezone=excluded.timezone,currency=excluded.currency,context_version=merchant_profiles.context_version+1,updated_at=excluded.updated_at").bind(user.id,p.business_name,p.business_model,p.primary_objective,JSON.stringify(p.secondary_objectives),JSON.stringify(p.constraints),p.brand_guidelines,p.timezone,p.currency,at).run();
 await env.NODUS_DB.prepare("INSERT INTO agent_memory_events(id,tenant_id,event_type,subject,content_json,confidence,created_at) VALUES(?,?,'merchant_context_updated','merchant_profile',?,1,?)").bind(id(),user.id,JSON.stringify(p),at).run();
 return json({ok:true,profile:p});
}
