import { json, currentUser, id, now } from "../../_lib/db.js";
export async function onRequestPost({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON."},400)}
 const task=await env.NODUS_DB.prepare("SELECT id,run_id,action_type,status,title FROM sales_agent_tasks WHERE id=? AND tenant_id=?").bind(String(b.task_id||""),user.id).first();
 if(!task)return json({error:"Task not found."},404);
 if(task.status!=="awaiting_approval")return json({error:"This task is not awaiting approval."},409);
 const at=now(),approvalId=id();
 await env.NODUS_DB.prepare("INSERT INTO approvals(id,tenant_id,task_id,decision,decided_by,reason,created_at) VALUES(?,?,?,'approved',?,?,?)").bind(approvalId,user.id,task.id,user.email,String(b.reason||"Approved by workspace owner").slice(0,500),at).run();
 await env.NODUS_DB.prepare("UPDATE sales_agent_tasks SET status='approved' WHERE id=? AND tenant_id=?").bind(task.id,user.id).run();
 await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,task_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,?,?,'approved',?,?,?,?)").bind(id(),user.id,task.run_id,task.id,task.action_type,JSON.stringify({title:task.title}),JSON.stringify({approval_id:approvalId}),"Approval recorded. No external action is executed by this endpoint.",at).run();
 return json({ok:true,status:"approved",message:"Approval recorded. External execution is not enabled for this action yet."});
}