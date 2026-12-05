import {json,currentUser,id,now} from "../../_lib/db.js";
export async function onRequestPost({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 let b;try{b=await request.json()}catch{return json({error:"Invalid JSON."},400)}
 const task=await env.NODUS_DB.prepare("SELECT id,run_id,action_type,status,title,payload_json FROM sales_agent_tasks WHERE id=? AND tenant_id=?").bind(String(b.task_id||""),user.id).first();
 if(!task)return json({error:"Task not found."},404);
 if(task.status!=="awaiting_approval")return json({error:"This task is not awaiting approval."},409);
 const policy=await env.NODUS_DB.prepare("SELECT pause_all,blocked_actions FROM agent_policies WHERE tenant_id=?").bind(user.id).first();
 if(policy?.pause_all)return json({error:"NODUS is paused. Resume operations before approving actions."},423);
 let blocked=[];try{blocked=JSON.parse(policy?.blocked_actions||"[]")}catch{}
 if(blocked.includes(task.action_type))return json({error:"This action type is blocked by current policy."},403);
 const at=now(),approvalId=id();
 if(task.action_type==="crm_follow_up_draft"){
  let payload={};try{payload=JSON.parse(task.payload_json||"{}")}catch{}
  const dealId=payload.action?.deal_id;
  if(!dealId)return json({error:"The approved task has no valid deal reference."},409);
  const deal=await env.NODUS_DB.prepare("SELECT d.id,d.name,d.next_step,a.name AS company,c.name AS contact_name FROM sales_deals d LEFT JOIN sales_accounts a ON a.id=d.account_id LEFT JOIN sales_contacts c ON c.id=d.contact_id WHERE d.id=? AND d.tenant_id=? AND d.status='open'").bind(dealId,user.id).first();
  if(!deal)return json({error:"The sales opportunity no longer exists or is no longer open."},409);
  await env.NODUS_DB.prepare("INSERT INTO approvals(id,tenant_id,task_id,decision,decided_by,reason,created_at) VALUES(?,?,?,'approved',?,?,?)").bind(approvalId,user.id,task.id,user.email,String(b.reason||"Approved by workspace owner").slice(0,500),at).run();
  const greeting=deal.contact_name?"Hi "+deal.contact_name+",":"Hello,";
  const context=deal.next_step?"The next step we had noted was: "+deal.next_step+". ":"";
  const draft=greeting+"\n\nI wanted to follow up on "+deal.name+". "+context+"Would it be useful to agree on the best next step?\n\nBest";
  const activityId=id();
  await env.NODUS_DB.prepare("INSERT INTO sales_activities(id,tenant_id,deal_id,activity_type,subject,body,status,source,created_at) VALUES(?,?,?,'follow_up_draft',?,?,'draft','nodus',?)").bind(activityId,user.id,deal.id,"Follow-up draft — "+(deal.company||"account"),draft,at).run();
  await env.NODUS_DB.prepare("UPDATE sales_agent_tasks SET status='completed',completed_at=? WHERE id=? AND tenant_id=?").bind(at,task.id,user.id).run();
  await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,task_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,?,?,'verified',?,?,?,?)").bind(id(),user.id,task.run_id,task.id,task.action_type,JSON.stringify({deal_id:deal.id}),JSON.stringify({activity_id:activityId,status:"draft"}),"Approved draft created and stored. No message was sent.",at).run();
  return json({ok:true,status:"verified",activity_id:activityId,message:"Approved follow-up draft created in your workspace. It has not been sent."});
 }
 await env.NODUS_DB.prepare("INSERT INTO approvals(id,tenant_id,task_id,decision,decided_by,reason,created_at) VALUES(?,?,?,'approved',?,?,?)").bind(approvalId,user.id,task.id,user.email,String(b.reason||"Approved by workspace owner").slice(0,500),at).run();
 await env.NODUS_DB.prepare("UPDATE sales_agent_tasks SET status='approved' WHERE id=? AND tenant_id=?").bind(task.id,user.id).run();
 await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,task_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,?,?,'approved',?,?,?,?)").bind(id(),user.id,task.run_id,task.id,task.action_type,JSON.stringify({title:task.title}),JSON.stringify({approval_id:approvalId}),"Approval recorded. This action has no configured external execution adapter.",at).run();
 return json({ok:true,status:"approved",message:"Approval recorded. No external action was executed."});
}