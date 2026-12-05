import {json,currentUser,id,now} from "../../_lib/db.js";
import {buildOperatingPlan} from "../../_lib/agent-engine.js";
async function ensureTenant(env,user){await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();await env.NODUS_DB.prepare("INSERT OR IGNORE INTO agent_policies(tenant_id) VALUES(?)").bind(user.id).run();}
export async function onRequestPost({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);await ensureTenant(env,user);
 const policy=await env.NODUS_DB.prepare("SELECT * FROM agent_policies WHERE tenant_id=?").bind(user.id).first();if(policy?.pause_all)return json({error:"NODUS autonomous operation is paused by merchant policy."},423);
 const store=await env.NODUS_DB.prepare("SELECT shop_domain FROM sales_shopify_stores WHERE user_id=? AND status='connected' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();if(!store)return json({error:"Connect Shopify and synchronise data before operating."},409);
 const snapshot=await env.NODUS_DB.prepare("SELECT metrics_json,currency,period_start,period_end,synced_at FROM sales_store_metrics WHERE user_id=? AND shop_domain=? ORDER BY synced_at DESC LIMIT 1").bind(user.id,store.shop_domain).first();if(!snapshot)return json({error:"No store snapshot exists. Synchronise Shopify first."},409);
 const row=await env.NODUS_DB.prepare("SELECT * FROM merchant_profiles WHERE tenant_id=?").bind(user.id).first(),profile=row?{...row,secondary_objectives:JSON.parse(row.secondary_objectives_json||"[]"),constraints:JSON.parse(row.constraints_json||"{}")}:{primary_objective:"profitable_sales_growth",currency:snapshot.currency};
 const metrics=JSON.parse(snapshot.metrics_json),plan=buildOperatingPlan(metrics,profile,policy||{}),runId=id(),at=now();
 await env.NODUS_DB.prepare("INSERT INTO sales_agent_runs(id,tenant_id,trigger_type,objective,status,input_json,started_at,created_at) VALUES(?,?,'merchant_operating_cycle',?,'running',?,?,?)").bind(runId,user.id,"Operate store "+store.shop_domain+" against "+profile.primary_objective+".",JSON.stringify({shop:store.shop_domain,snapshot_at:snapshot.synced_at,plan_version:plan.version}),at,at).run();
 let created=0,duplicates=0;
 for(const signal of plan.signals){
  const exists=await env.NODUS_DB.prepare("SELECT id FROM sales_opportunities WHERE tenant_id=? AND kind=? AND title=? AND status='open' AND created_at>=datetime('now','-7 days') LIMIT 1").bind(user.id,signal.kind,signal.title).first();if(exists){duplicates++;continue;}
  const oid=id(),tid=id(),decision=signal.decision;
  await env.NODUS_DB.prepare("INSERT INTO sales_opportunities(id,tenant_id,source,kind,title,summary,evidence_json,estimated_value_minor,currency,confidence,status,created_at,updated_at) VALUES(?,?,'nodus_native',?,?,?,?,?,?,?,'open',?,?)").bind(oid,user.id,signal.kind,signal.title,signal.summary,JSON.stringify(signal.evidence),null,metrics.currency||"USD",signal.confidence,at,at).run();
  await env.NODUS_DB.prepare("INSERT INTO sales_agent_tasks(id,tenant_id,run_id,opportunity_id,action_type,title,description,payload_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(tid,user.id,runId,oid,signal.action.type,signal.action.title,signal.action.description,JSON.stringify({decision,evidence:signal.evidence,priority_score:signal.priority_score}),decision.status==="permitted_internal"?"proposed":"awaiting_approval",at).run();
  await env.NODUS_DB.prepare("INSERT INTO agent_decision_records(id,tenant_id,run_id,decision_type,objective,evidence_json,selected_action_json,policy_result,confidence,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id(),user.id,runId,signal.kind,profile.primary_objective,JSON.stringify(signal.evidence),JSON.stringify(signal.action),decision.status,signal.confidence,at).run();created++;
 }
 plan.summary.opportunities_created=created;plan.summary.duplicates_suppressed=duplicates;
 await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='succeeded',result_json=?,finished_at=? WHERE id=?").bind(JSON.stringify(plan),now(),runId).run();
 await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,'native_operating_cycle','proposed',?,?,?,?)").bind(id(),user.id,runId,JSON.stringify({shop:store.shop_domain,snapshot_at:snapshot.synced_at}),JSON.stringify(plan.summary),"Native deterministic analysis only; no external commerce action was executed.",now()).run();
 return json({run_id:runId,status:"succeeded",plan});
}
