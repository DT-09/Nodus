import {schema,json,currentUser} from "../_lib/db.js";
export async function onRequestGet({request,env}) {
  const user=await currentUser(request,env); if(!user)return json({error:"Sign in required."},401);
  await schema(env.NODUS_DB);
  const {results=[]}=await env.NODUS_DB.prepare("SELECT r.id,r.status,r.model,r.created_at,r.error,l.name,l.company FROM agent_runs r JOIN leads l ON l.id=r.lead_id WHERE r.user_id=? ORDER BY r.created_at DESC LIMIT 50").bind(user.id).all();
  const tasks=await env.NODUS_DB.prepare("SELECT t.id,t.title,t.status,t.due_at,l.name AS lead_name FROM tasks t JOIN leads l ON l.id=t.lead_id WHERE t.user_id=? AND t.status='open' ORDER BY t.created_at DESC LIMIT 50").bind(user.id).all();
  return json({runs:results,tasks:tasks.results||[]});
}