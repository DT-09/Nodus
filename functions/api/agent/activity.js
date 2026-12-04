import { json, currentUser } from "../../_lib/db.js";
export async function onRequestGet({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();
 const [runs,tasks,opportunities]=await Promise.all([
  env.NODUS_DB.prepare("SELECT id,trigger_type,objective,status,started_at,finished_at,created_at,result_json,error_message FROM sales_agent_runs WHERE tenant_id=? ORDER BY created_at DESC LIMIT 30").bind(user.id).all(),
  env.NODUS_DB.prepare("SELECT id,run_id,opportunity_id,action_type,title,description,status,scheduled_for,created_at FROM sales_agent_tasks WHERE tenant_id=? ORDER BY created_at DESC LIMIT 60").bind(user.id).all(),
  env.NODUS_DB.prepare("SELECT id,kind,title,summary,evidence_json,confidence,status,created_at FROM sales_opportunities WHERE tenant_id=? ORDER BY created_at DESC LIMIT 50").bind(user.id).all()
 ]);
 return json({runs:runs.results||[],tasks:tasks.results||[],opportunities:opportunities.results||[]});
}