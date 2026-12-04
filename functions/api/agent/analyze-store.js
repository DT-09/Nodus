import { json, currentUser, id, now } from "../../_lib/db.js";
export async function onRequestPost({request,env}) {
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 if(!env.AI)return json({error:"Cloudflare AI binding is unavailable."},503);
 const sub=await env.NODUS_DB.prepare("SELECT status FROM user_subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").bind(user.id).first();
 if(!sub||sub.status!=="ACTIVE")return json({error:"An active NODUS subscription is required to run store analysis."},402);
 const store=await env.NODUS_DB.prepare("SELECT shop_domain,status FROM sales_shopify_stores WHERE user_id=? AND status='connected' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
 if(!store)return json({error:"Connect Shopify and synchronise store data first."},409);
 const snapshot=await env.NODUS_DB.prepare("SELECT metrics_json,period_start,period_end,currency FROM sales_store_metrics WHERE user_id=? AND shop_domain=? ORDER BY synced_at DESC LIMIT 1").bind(user.id,store.shop_domain).first();
 if(!snapshot)return json({error:"No Shopify snapshot found. Run a store sync first."},409);
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(user.id).run();
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO agent_policies(tenant_id) VALUES(?)").bind(user.id).run();
 const metrics=JSON.parse(snapshot.metrics_json),runId=id(),at=now(),objective="Identify evidence-backed sales opportunities and propose safe next actions for the connected Shopify store.";
 await env.NODUS_DB.prepare("INSERT INTO sales_agent_runs(id,tenant_id,trigger_type,objective,status,input_json,started_at,created_at) VALUES(?,?,'manual_analysis',?,'running',?,?,?)").bind(runId,user.id,objective,JSON.stringify({shop:store.shop_domain,metrics}),at,at).run();
 try {
  const prompt=`You are NODUS, a rigorous Shopify sales-operations analyst. Analyse only the supplied aggregate store metrics. Do not invent customer details, market facts, causes, margins, conversion rates or revenue forecasts. Distinguish observed facts from hypotheses. Return ONLY valid JSON with keys: executive_summary (string), health_signals (array of {signal,observation,confidence}), opportunities (array of {kind,title,summary,evidence,confidence,estimated_value_minor,action_type,action_title,action_description}), data_gaps (array), next_review_in_hours (number). Opportunities must be specific, useful and grounded in the observed metrics. If data is insufficient, say so and return fewer opportunities. Never propose contacting customers, issuing discounts, publishing campaigns, changing prices or editing the store without explicit human approval. estimated_value_minor must be null unless directly computable from supplied data. Currency is ${metrics.currency}. Metrics: ${JSON.stringify(metrics)}`;
  const response=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:"Return valid JSON only. Be conservative, evidence-led and precise."},{role:"user",content:prompt}],max_tokens:1800,temperature:0.15});
  const raw=response.response||response.output_text||"";
  const result=JSON.parse(raw.replace(/^\s*```json|\s*```$/g,"").trim());
  if(!Array.isArray(result.opportunities))throw new Error("Model response did not contain an opportunities array.");
  const saved=[];
  for(const o of result.opportunities.slice(0,12)){
   const oid=id(),tid=id(),confidence=Math.max(0,Math.min(1,Number(o.confidence)||0));
   await env.NODUS_DB.prepare("INSERT INTO sales_opportunities(id,tenant_id,source,kind,title,summary,evidence_json,estimated_value_minor,currency,confidence,status,created_at,updated_at) VALUES(?,?,'shopify_agent',?,?,?,?,?,?,?,'open',?,?)")
    .bind(oid,user.id,String(o.kind||"sales_opportunity").slice(0,60),String(o.title||"Untitled opportunity").slice(0,180),String(o.summary||"").slice(0,2000),JSON.stringify(o.evidence||[]),Number.isSafeInteger(o.estimated_value_minor)?o.estimated_value_minor:null,metrics.currency,confidence,at,at).run();
   await env.NODUS_DB.prepare("INSERT INTO sales_agent_tasks(id,tenant_id,run_id,opportunity_id,action_type,title,description,payload_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,'awaiting_approval',?)")
    .bind(tid,user.id,runId,oid,String(o.action_type||"review").slice(0,60),String(o.action_title||"Review recommendation").slice(0,180),String(o.action_description||"").slice(0,2000),JSON.stringify({approval_required:true}),at).run();
   saved.push({opportunity_id:oid,task_id:tid,title:o.title});
  }
  await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='succeeded',result_json=?,finished_at=? WHERE id=?").bind(JSON.stringify(result),now(),runId).run();
  await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,'store_analysis','verified',?,?,?,?)")
   .bind(id(),user.id,runId,JSON.stringify({shop:store.shop_domain,metrics_period:[snapshot.period_start,snapshot.period_end]}),JSON.stringify({opportunities_created:saved.length}),"Analysis only; no external merchant action was executed.",now()).run();
  return json({run_id:runId,status:"succeeded",result,created:saved});
 } catch(e) {
  await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='failed',error_message=?,finished_at=? WHERE id=?").bind(String(e.message||"Agent analysis failed").slice(0,500),now(),runId).run();
  return json({error:"Store analysis failed; the run was recorded.",run_id:runId},502);
 }
}