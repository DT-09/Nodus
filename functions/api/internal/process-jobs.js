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
export async function onRequestPost({request,env}) {
 const bearer=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!bearer)return json({error:"Unauthorized."},401);
 const tokenHash=await hash(bearer),key=await env.NODUS_DB.prepare("SELECT id FROM sales_operator_keys WHERE token_hash=? AND active=1").bind(tokenHash).first();
 if(!key)return json({error:"Unauthorized."},401);
 const due=await env.NODUS_DB.prepare("SELECT id,user_id,shop_domain,job_type,payload_json,attempts FROM sales_jobs WHERE status='queued' AND run_after<=? ORDER BY run_after ASC LIMIT 5").bind(Math.floor(Date.now()/1000)).all();
 const results=[];
 for(const job of due.results||[]){
  const claim=await env.NODUS_DB.prepare("UPDATE sales_jobs SET status='running',attempts=attempts+1,updated_at=? WHERE id=? AND status='queued'").bind(now(),job.id).run();
  if((claim.meta?.changes??0)!==1)continue;
  try{
   const metrics=await syncStore(env,job.user_id,job.shop_domain);
   const payload=JSON.parse(job.payload_json||"{}");
   if(payload.webhook_id)await env.NODUS_DB.prepare("UPDATE sales_webhook_receipts SET status='processed' WHERE webhook_id=?").bind(payload.webhook_id).run();
   await env.NODUS_DB.prepare("UPDATE sales_jobs SET status='succeeded',last_error=NULL,updated_at=? WHERE id=?").bind(now(),job.id).run();
   results.push({job_id:job.id,status:"succeeded",shop:job.shop_domain,orders:metrics.orders_observed});
  }catch(e){
   const attempts=Number(job.attempts||0)+1,terminal=attempts>=5,delay=Math.min(3600,60*Math.pow(2,attempts));
   await env.NODUS_DB.prepare("UPDATE sales_jobs SET status=?,run_after=?,last_error=?,updated_at=? WHERE id=?").bind(terminal?"failed":"queued",Math.floor(Date.now()/1000)+delay,String(e.message||"Job failed").slice(0,500),now(),job.id).run();
   results.push({job_id:job.id,status:terminal?"failed":"retry_scheduled",error:String(e.message||"Job failed").slice(0,200)});
  }
 }
 return json({ok:true,processed:results.length,results,timestamp:now()});
}