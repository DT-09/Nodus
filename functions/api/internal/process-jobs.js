import { json, now, hash } from "../../_lib/db.js";
import { getStoreToken, shopifyGraphql } from "../../_lib/shopify.js";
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
 const policy=await env.NODUS_DB.prepare("SELECT pause_all FROM agent_policies WHERE tenant_id=?").bind(userId).first();
 if(policy?.pause_all)return {skipped:true,reason:"Automation paused by merchant."};
 const sub=await env.NODUS_DB.prepare("SELECT status FROM user_subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1").bind(userId).first();
 if(!sub||sub.status!=="ACTIVE")return {skipped:true,reason:"No active subscription."};
 if(!env.AI)throw new Error("Cloudflare AI binding is unavailable.");
 const snapshot=await env.NODUS_DB.prepare("SELECT metrics_json,period_start,period_end,currency FROM sales_store_metrics WHERE user_id=? AND shop_domain=? ORDER BY synced_at DESC LIMIT 1").bind(userId,shop).first();
 if(!snapshot)throw new Error("No Shopify metrics available for analysis.");
 const metrics=JSON.parse(snapshot.metrics_json),runId=crypto.randomUUID(),at=now();
 const objective="Autonomously review the connected Shopify store's sales signals and create evidence-backed opportunities for merchant review.";
 await env.NODUS_DB.prepare("INSERT INTO sales_agent_runs(id,tenant_id,trigger_type,objective,status,input_json,started_at,created_at) VALUES(?,?,'scheduled_store_review',?,'running',?,?,?)").bind(runId,userId,objective,JSON.stringify({shop,metrics}),at,at).run();
 try{
  const prompt=`You are NODUS, a rigorous Shopify sales-operations analyst. Analyse only the supplied aggregate store metrics. Do not invent customer details, market facts, causes, margins, conversion rates or revenue forecasts. Distinguish observed facts from hypotheses. Return ONLY valid JSON with keys: executive_summary (string), health_signals (array of {signal,observation,confidence}), opportunities (array of {kind,title,summary,evidence,confidence,estimated_value_minor,action_type,action_title,action_description}), data_gaps (array), next_review_in_hours (number). Opportunities must be specific, useful and grounded in the observed metrics. If data is insufficient, say so and return fewer opportunities. Never propose contacting customers, issuing discounts, publishing campaigns, changing prices or editing the store without explicit human approval. estimated_value_minor must be null unless directly computable from supplied data. Currency is ${metrics.currency}. Metrics: ${JSON.stringify(metrics)}`;
  const response=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:"Return valid JSON only. Be conservative, evidence-led and precise."},{role:"user",content:prompt}],max_tokens:1800,temperature:0.15});
  const raw=response.response||response.output_text||"",result=JSON.parse(raw.replace(/^\s*```json|\s*```$/g,"").trim());
  if(!Array.isArray(result.opportunities))throw new Error("Model response did not contain an opportunities array.");
  let created=0;
  for(const o of result.opportunities.slice(0,12)){
   const title=String(o.title||"Untitled opportunity").slice(0,180);
   const duplicate=await env.NODUS_DB.prepare("SELECT id FROM sales_opportunities WHERE tenant_id=? AND title=? AND status='open' AND created_at>=datetime('now','-7 days') LIMIT 1").bind(userId,title).first();
   if(duplicate)continue;
   const oid=crypto.randomUUID(),tid=crypto.randomUUID(),confidence=Math.max(0,Math.min(1,Number(o.confidence)||0));
   await env.NODUS_DB.prepare("INSERT INTO sales_opportunities(id,tenant_id,source,kind,title,summary,evidence_json,estimated_value_minor,currency,confidence,status,created_at,updated_at) VALUES(?,?,'shopify_agent',?,?,?,?,?,?,?,'open',?,?)")
    .bind(oid,userId,String(o.kind||"sales_opportunity").slice(0,60),title,String(o.summary||"").slice(0,2000),JSON.stringify(o.evidence||[]),Number.isSafeInteger(o.estimated_value_minor)?o.estimated_value_minor:null,metrics.currency,confidence,at,at).run();
   await env.NODUS_DB.prepare("INSERT INTO sales_agent_tasks(id,tenant_id,run_id,opportunity_id,action_type,title,description,payload_json,status,created_at) VALUES(?,?,?,?,?,?,?,?,'awaiting_approval',?)")
    .bind(tid,userId,runId,oid,String(o.action_type||"review").slice(0,60),String(o.action_title||"Review recommendation").slice(0,180),String(o.action_description||"").slice(0,2000),JSON.stringify({approval_required:true}),at).run();
   created++;
  }
  await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='succeeded',result_json=?,finished_at=? WHERE id=?").bind(JSON.stringify(result),now(),runId).run();
  await env.NODUS_DB.prepare("INSERT INTO sales_action_log(id,tenant_id,run_id,action_type,status,request_json,result_json,policy_reason,created_at) VALUES(?,?,?,'scheduled_store_analysis','verified',?,?,?,?)")
   .bind(crypto.randomUUID(),userId,runId,JSON.stringify({shop,period_start:snapshot.period_start,period_end:snapshot.period_end}),JSON.stringify({opportunities_created:created}),"Read-only analysis. No external sales action was executed.",now()).run();
  return {run_id:runId,status:"succeeded",opportunities_created:created};
 }catch(e){
  await env.NODUS_DB.prepare("UPDATE sales_agent_runs SET status='failed',error_message=?,finished_at=? WHERE id=?").bind(String(e.message||"Analysis failed").slice(0,500),now(),runId).run();
  throw e;
 }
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