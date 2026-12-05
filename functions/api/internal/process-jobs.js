import { json, now, hash } from "../../_lib/db.js";
import { getStoreToken, shopifyGraphql } from "../../_lib/shopify.js";
import { buildOperatingPlan, applyMerchantPreferences } from "../../_lib/agent-engine.js";
async function syncStore(env,userId,shop) {
 const store=await env.NODUS_DB.prepare("SELECT * FROM sales_shopify_stores WHERE user_id=? AND shop_domain=? AND status='connected'").bind(userId,shop).first();
 if(!store)throw new Error("Connected Shopify store not found.");
 const token=await getStoreToken(env.NODUS_DB,store,env);
 const query=`query NodusSalesSnapshot {
  shop { name currencyCode ianaTimezone }
  orders(first:100,sortKey:CREATED_AT,reverse:true) {
   edges { node { id name createdAt currencyCode currentTotalPriceSet { shopMoney { amount currencyCode } } totalDiscountsSet { shopMoney { amount } } lineItems(first:50) { edges { node { quantity } } } } }
   pageInfo { hasNextPage }
  }
  products(first:100,sortKey:UPDATED_AT,reverse:true) { edges { node { id title status totalInventory } } pageInfo { hasNextPage } }
 }`;
 const data=await shopifyGraphql(shop,token,query),orders=data.orders.edges.map(x=>x.node),products=data.products.edges.map(x=>x.node);
 const revenue=orders.reduce((s,o)=>s+Number(o.currentTotalPriceSet?.shopMoney?.amount||0),0);
 const discounts=orders.reduce((s,o)=>s+Number(o.totalDiscountsSet?.shopMoney?.amount||0),0);
 const units=orders.reduce((s,o)=>s+o.lineItems.edges.reduce((n,e)=>n+Number(e.node.quantity||0),0),0);
 const metrics={shop_name:data.shop.name,currency:data.shop.currencyCode,timezone:data.shop.ianaTimezone,orders_observed:orders.length,revenue_observed:Number(revenue.toFixed(2)),average_order_value:orders.length?Number((revenue/orders.length).toFixed(2)):0,discounts_observed:Number(discounts.toFixed(2)),units_sold:units,products_observed:products.length,products_out_of_stock:products.filter(p=>Number(p.totalInventory||0)<=0&&p.status==="ACTIVE").length,products_low_inventory:products.filter(p=>Number(p.totalInventory||0)>0&&Number(p.totalInventory)<=5&&p.status==="ACTIVE").length,orders_truncated:data.orders.pageInfo.hasNextPage,products_truncated:data.products.pageInfo.hasNextPage,latest_order_at:orders[0]?.createdAt||null,coverage_note:"Latest 100 orders and 100 products; not a complete historical export."};
 const at=now(),start=new Date(Date.now()-30*86400000).toISOString(),end=at;
 await env.NODUS_DB.prepare("INSERT INTO sales_store_metrics(id,user_id,shop_domain,period_start,period_end,currency,metrics_json,synced_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(shop_domain,period_start,period_end) DO UPDATE SET metrics_json=excluded.metrics_json,currency=excluded.currency,synced_at=excluded.synced_at").bind(crypto.randomUUID(),userId,shop,start,end,metrics.currency,JSON.stringify(metrics),at).run();
 await env.NODUS_DB.prepare("UPDATE sales_shopify_stores SET last_sync_at=?,updated_at=? WHERE id=?").bind(at,at,store.id).run();
 return metrics;
}
async function analyseStore(env,userId,shop) {
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) SELECT id,company,email,password_hash,'trial','active',created_at,created_at FROM users WHERE id=?").bind(userId).run();
 await env.NODUS_DB.prepare("INSERT OR IGNORE INTO agent_policies(tenant_id) VALUES(?)").bind(userId).run();
 const policy=await env.NODUS_DB.prepare("SELECT * FROM agent_policies WHERE tenant_id=?").bind(userId).first();
 if(policy?.pause_all)return {skipped:true,reason:"Automation paused by merchant."};
 const sub=await env.NODUS_DB.prepare("SELECT status FROM user_subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").bind(userId).first();
 if(!sub||sub.status!=="ACTIVE")return {skipped:true,reason:"No active subscription."};
 const snapshot=await env.NODUS_DB.prepare("SELECT metrics_json,period_start,period_end,currency,synced_at FROM sales_store_metrics WHERE user_id=? AND shop_domain=? ORDER BY synced_at DESC LIMIT 1").bind(userId,shop).first();
 if(!snapshot)throw new Error("No Shopify metrics available for analysis.");
 const row=await env.NODUS_DB.prepare("SELECT * FROM merchant_profiles WHERE tenant_id=?").bind(userId).first();
 const baseProfile=row?{...row,secondary_objectives:JSON.parse(row.secondary_objectives_json||"[]"),constraints:JSON.parse(row.constraints_json||"{}")}:{primary_objective:"profitable_sales_growth",currency:snapshot.currency};
 const prefRows=await env.NODUS_DB.prepare("SELECT preference_key,preference_value_json FROM merchant_preferences WHERE tenant_id=? AND status=?").bind(userId,"active").all();
 const profile=applyMerchantPreferences(baseProfile,prefRows.results||[]);
 const metrics=JSON.parse(snapshot.metrics_json),plan=buildOperatingPlan(metrics,profile,policy||{}),runId=crypto.randomUUID(),at=now();
 await env.NODUS_DB.prepare("INSERT INTO sales_agent_runs(id,tenant_id,trigger_type,objective,status,input_json,started_at,created_at) VALUES(?,?,'scheduled_native_cycle',?,'running',?,?,?)").bind(runId,userId,"Scheduled NODUS cycle for "+shop+" against "+profile.primary_objective+".",JSON.stringify({shop,snapshot_at:snapshot.synced_at,plan_version:plan.version}),at,at).run();
 let created=0,duplicates=0;
 for(const signal of plan.signals){
  const duplicate=await env.NODUS_DB.prepare("SELECT id FROM sales_opportunities WHERE tenant_id=? AND kind=? AND title=? AND status='open' AND created_at>=datetime('now','-7 days') LIMIT 1").bind(userId,signal.kind,signal.title).first();
  if(duplicate){duplicates++;continue;}
  const oid=crypto.randomUUID(),tid=crypto.randomUUID(),decision=signal.decision;
  await env.NODUS_DB.prepare("INSERT INTO sales_opportunities(id,tenant_id,source,kind,title,summary,evidence_json,estimated_value_minor,currency,confidence,status,created_at,updated_at) VALUES(?,?,'nodus_native',?,?,?,?,?,?,?,'open',?,?)").bind(oid,userId,signal.kind,signal.title,signal.summary,JSON.stringify(signal.evidence),null,metrics.currency||"USD",signal.confidence,at,at).run();
  await env.NODUS_DB.prepare("INSERT INTO sales_agent_tasks(id,tenant_id,run_id,opportunity_id,action_type,title,description,payload_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(tid,userId,runId,oid,signal.action.type,signal.action.title,signal.action.description,JSON.stringify({decision,evidence:signal.evidence,priority_score:signal.priority_score}),decision.status==="permitted_internal"?"proposed":"awaiting_approval",at).run();
  await env.NODUS_DB.prepare("INSERT INTO agent_decision_records(id,tenant_id,run_id,decision_type,objective,evidence_json,selected_action_json,policy_result,confidence,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),userId,runId,signal.kind,profile.primary_objective,JSON.stringify(signal.evidence),JSON.stringify(signal.action),decision.status,signal.confidence,at).run();
  created++;
 }
 plan.summary.opportunities_created=created;plan.summary.duplicates_suppressed=duplicates;
 await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='succeeded',result_json=?,finished_at=? WHERE id=?").bind(JSON.stringify(plan),now(),runId).run();
 await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,'native_scheduled_analysis','proposed',?,?,?,?)").bind(crypto.randomUUID(),userId,runId,JSON.stringify({shop,snapshot_at:snapshot.synced_at}),JSON.stringify(plan.summary),"Native deterministic analysis only; no external commerce action was executed.",now()).run();
 return {run_id:runId,status:"succeeded",signals_detected:plan.summary.signals_detected,opportunities_created:created,duplicates_suppressed:duplicates};
}
export async function onRequestPost({request,env}) {
 const auth=request.headers.get("authorization")||"",bearer=auth.startsWith("Bearer ")?auth.slice(7):"";
 if(!bearer)return json({error:"Unauthorized."},401);
 const tokenHash=await hash(bearer),key=await env.NODUS_DB.prepare("SELECT id FROM sales_operator_keys WHERE token_hash=? AND active=1").bind(tokenHash).first();
 if(!key)return json({error:"Unauthorized."},401);
 const cutoff=Math.floor(Date.now()/1000)-86400;
 const stale=await env.NODUS_DB.prepare("SELECT s.user_id,s.shop_domain FROM sales_shopify_stores s WHERE s.status='connected' AND (s.last_sync_at IS NULL OR s.last_sync_at<?) AND NOT EXISTS (SELECT 1 FROM sales_jobs j WHERE j.user_id=s.user_id AND j.shop_domain=s.shop_domain AND j.job_type='scheduled_sync' AND j.status IN ('queued','running')) LIMIT 20").bind(new Date(cutoff*1000).toISOString()).all();
 for(const s of stale.results||[])await env.NODUS_DB.prepare("INSERT INTO sales_jobs(id,user_id,shop_domain,job_type,payload_json,status,attempts,run_after,created_at,updated_at) VALUES(?,?,?,'scheduled_sync','{}','queued',0,?,?,?)").bind(crypto.randomUUID(),s.user_id,s.shop_domain,Math.floor(Date.now()/1000),now(),now()).run();
 const due=await env.NODUS_DB.prepare("SELECT id,user_id,shop_domain,job_type,payload_json,attempts FROM sales_jobs WHERE status='queued' AND run_after<=? ORDER BY run_after ASC LIMIT 5").bind(Math.floor(Date.now()/1000)).all();
 const results=[];
 for(const job of due.results||[]){
  const claim=await env.NODUS_DB.prepare("UPDATE sales_jobs SET status='running',attempts=attempts+1,updated_at=? WHERE id=? AND status='queued'").bind(now(),job.id).run();
  if((claim.meta?.changes??0)!==1)continue;
  try{
   let result;
   if(job.job_type==="store_analysis")result=await analyseStore(env,job.user_id,job.shop_domain);
   else{
    const metrics=await syncStore(env,job.user_id,job.shop_domain);
    const sub=await env.NODUS_DB.prepare("SELECT status FROM user_subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").bind(job.user_id).first();
    const policy=await env.NODUS_DB.prepare("SELECT pause_all FROM agent_policies WHERE tenant_id=?").bind(job.user_id).first();
    if(sub?.status==="ACTIVE"&&!policy?.pause_all){
     const exists=await env.NODUS_DB.prepare("SELECT id FROM sales_jobs WHERE user_id=? AND shop_domain=? AND job_type='store_analysis' AND status IN ('queued','running') LIMIT 1").bind(job.user_id,job.shop_domain).first();
     if(!exists)await env.NODUS_DB.prepare("INSERT INTO sales_jobs(id,user_id,shop_domain,job_type,payload_json,status,attempts,run_after,created_at,updated_at) VALUES(?,?,?,'store_analysis','{}','queued',0,?,?,?)").bind(crypto.randomUUID(),job.user_id,job.shop_domain,Math.floor(Date.now()/1000)+30,now(),now()).run();
    }
    const payload=JSON.parse(job.payload_json||"{}");
    if(payload.webhook_id)await env.NODUS_DB.prepare("UPDATE sales_webhook_receipts SET status='processed' WHERE webhook_id=?").bind(payload.webhook_id).run();
    result={orders:metrics.orders_observed,analysis_queued:sub?.status==="ACTIVE"&&!policy?.pause_all};
   }
   await env.NODUS_DB.prepare("UPDATE sales_jobs SET status='succeeded',last_error=NULL,updated_at=? WHERE id=?").bind(now(),job.id).run();
   results.push({job_id:job.id,status:"succeeded",shop:job.shop_domain,result});
  }catch(e){
   const attempts=Number(job.attempts||0)+1,terminal=attempts>=5,delay=Math.min(3600,60*Math.pow(2,attempts));
   await env.NODUS_DB.prepare("UPDATE sales_jobs SET status=?,run_after=?,last_error=?,updated_at=? WHERE id=?").bind(terminal?"failed":"queued",Math.floor(Date.now()/1000)+delay,String(e.message||"Job failed").slice(0,500),now(),job.id).run();
   results.push({job_id:job.id,status:terminal?"failed":"retry_scheduled",error:String(e.message||"Job failed").slice(0,200)});
  }
 }
 return json({ok:true,processed:results.length,results,timestamp:now()});
}