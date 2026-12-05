import {json,currentUser,now,id} from "../../_lib/db.js";
async function ensureTenant(env,user){await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();}
export async function onRequestGet({request,env}){const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);await ensureTenant(env,user);const r=await env.NODUS_DB.prepare("SELECT id,feedback_type,target_type,target_id,rating,message,structured_json,disposition,created_at FROM merchant_feedback WHERE tenant_id=? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();return json({feedback:r.results||[]});}
export async function onRequestPost({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);await ensureTenant(env,user);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON."},400)}
 if(!["correction","preference","rating","rejection","approval_feedback","general"].includes(b.feedback_type))return json({error:"Unsupported feedback_type."},400);
 const message=String(b.message||"").trim().slice(0,4000),rating=b.rating==null?null:Number(b.rating),structured=b.structured&&typeof b.structured==="object"&&!Array.isArray(b.structured)?b.structured:{};
 if(!message&&!Object.keys(structured).length)return json({error:"Feedback message or structured feedback is required."},400);
 if(rating!==null&&(!Number.isInteger(rating)||rating<1||rating>5))return json({error:"rating must be an integer from 1 to 5."},400);
 const at=now(),fid=id();
 await env.NODUS_DB.prepare("INSERT INTO merchant_feedback(id,tenant_id,feedback_type,target_type,target_id,rating,message,structured_json,disposition,created_at) VALUES(?,?,?,?,?,?,?,?, 'received',?)").bind(fid,user.id,b.feedback_type,String(b.target_type||"").slice(0,60),String(b.target_id||"").slice(0,120),rating,message,JSON.stringify(structured),at).run();
 await env.NODUS_DB.prepare("INSERT INTO agent_memory_events(id,tenant_id,event_type,subject,content_json,confidence,source_ref,created_at) VALUES(?,?, 'merchant_feedback', ?, ?,1,?,?)").bind(id(),user.id,b.feedback_type,JSON.stringify({message,structured,rating}),fid,at).run();
 let updated=false;
 if(b.feedback_type==="preference"&&typeof structured.preference_key==="string"&&Object.hasOwn(structured,"preference_value")){
  const key=structured.preference_key,value=structured.preference_value;
  const objectives=["profitable_sales_growth","revenue_growth","retention","conversion","inventory_health","customer_experience"];
  const valid=(key==="primary_objective"&&objectives.includes(value))||(key==="discount_ceiling_percent"&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=100)||(key==="risk_tolerance"&&["low","medium","high"].includes(value))||(key==="excluded_signal_kinds"&&Array.isArray(value)&&value.length<=30&&value.every(x=>typeof x==="string"&&x.length<=80));
  if(!valid)return json({error:"Unsupported preference key or invalid preference value."},400);
  await env.NODUS_DB.prepare("INSERT INTO merchant_preferences(id,tenant_id,preference_key,preference_value_json,source,confidence,status,updated_at) VALUES(?,?,?,?, 'explicit',1,'active',?) ON CONFLICT(tenant_id,preference_key) DO UPDATE SET preference_value_json=excluded.preference_value_json,source='explicit',confidence=1,status='active',updated_at=excluded.updated_at").bind(id(),user.id,key,JSON.stringify(value),at).run();
  await env.NODUS_DB.prepare("UPDATE merchant_feedback SET disposition='applied' WHERE id=?").bind(fid).run();updated=true;
 }
 return json({ok:true,feedback_id:fid,preference_updated:updated,disposition:updated?"applied":"received"});
}
