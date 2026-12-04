import { json, currentUser, id, now } from "../../_lib/db.js";
import { getStoreToken, shopifyGraphql } from "../../_lib/shopify.js";
export async function onRequestPost({request,env}) {
 const user=await currentUser(request,env); if(!user)return json({error:"Sign in required."},401);
 const store=await env.NODUS_DB.prepare("SELECT * FROM sales_shopify_stores WHERE user_id=? AND status='connected' ORDER BY created_at DESC LIMIT 1").bind(user.id).first();
 if(!store)return json({error:"Connect a Shopify store first."},409);
 try {
  const token=await getStoreToken(env.NODUS_DB,store,env);
  const query=`query NodusSalesSnapshot {
    shop { name currencyCode ianaTimezone }
    orders(first:100,sortKey:CREATED_AT,reverse:true) {
      edges { node { id name createdAt currencyCode currentTotalPriceSet { shopMoney { amount currencyCode } } totalDiscountsSet { shopMoney { amount } } lineItems(first:50) { edges { node { quantity } } } } }
      pageInfo { hasNextPage }
    }
    products(first:100,sortKey:UPDATED_AT,reverse:true) {
      edges { node { id title status totalInventory } }
      pageInfo { hasNextPage }
    }
  }`;
  const data=await shopifyGraphql(store.shop_domain,token,query);
  const orders=data.orders.edges.map(x=>x.node), products=data.products.edges.map(x=>x.node);
  const revenue=orders.reduce((s,o)=>s+Number(o.currentTotalPriceSet?.shopMoney?.amount||0),0);
  const discounts=orders.reduce((s,o)=>s+Number(o.totalDiscountsSet?.shopMoney?.amount||0),0);
  const units=orders.reduce((s,o)=>s+o.lineItems.edges.reduce((n,e)=>n+Number(e.node.quantity||0),0),0);
  const currency=data.shop.currencyCode||orders[0]?.currencyCode||"USD";
  const metrics={shop_name:data.shop.name,currency,timezone:data.shop.ianaTimezone,orders_observed:orders.length,revenue_observed:Number(revenue.toFixed(2)),average_order_value:orders.length?Number((revenue/orders.length).toFixed(2)):0,discounts_observed:Number(discounts.toFixed(2)),units_sold:units,products_observed:products.length,products_out_of_stock:products.filter(p=>Number(p.totalInventory||0)<=0&&p.status==="ACTIVE").length,products_low_inventory:products.filter(p=>Number(p.totalInventory||0)>0&&Number(p.totalInventory)<=5&&p.status==="ACTIVE").length,orders_truncated:data.orders.pageInfo.hasNextPage,products_truncated:data.products.pageInfo.hasNextPage,latest_order_at:orders[0]?.createdAt||null,coverage_note:"Latest 100 orders and 100 products; not a complete historical export."};
  const at=now(),start=new Date(Date.now()-30*86400000).toISOString(),end=at;
  await env.NODUS_DB.prepare("INSERT INTO sales_store_metrics(id,user_id,shop_domain,period_start,period_end,currency,metrics_json,synced_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(shop_domain,period_start,period_end) DO UPDATE SET metrics_json=excluded.metrics_json,currency=excluded.currency,synced_at=excluded.synced_at")
   .bind(id(),user.id,store.shop_domain,start,end,currency,JSON.stringify(metrics),at).run();
  await env.NODUS_DB.prepare("UPDATE sales_shopify_stores SET last_sync_at=?,updated_at=? WHERE id=?").bind(at,at,store.id).run();
  return json({ok:true,store:{shop:store.shop_domain,name:data.shop.name},metrics});
 } catch(e) { return json({error:String(e.message||"Shopify sync failed.").slice(0,500)},502); }
}