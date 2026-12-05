import { json } from "../_lib/db.js";

const REQUIRED_TABLES = ["users","sessions","tenants","agent_policies","merchant_profiles","merchant_feedback","sales_accounts","sales_contacts","sales_deals","sales_agent_runs","sales_agent_tasks","sales_opportunities","sales_action_log"];

export async function onRequestGet({env}) {
 let database={ok:false},missingTables=REQUIRED_TABLES;
 try {
  await env.NODUS_DB.prepare("SELECT 1 AS ok").first();
  const rows=await env.NODUS_DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  const present=new Set((rows.results||[]).map(x=>x.name));
  missingTables=REQUIRED_TABLES.filter(x=>!present.has(x));
  database={ok:true,schema_ready:missingTables.length===0,missing_tables:missingTables};
 } catch {
  database={ok:false,schema_ready:false};
 }
 const integrations={
  paypal_checkout:!!(env.PAYPAL_CLIENT_ID&&env.PAYPAL_CLIENT_SECRET&&env.PAYPAL_PLAN_ID),
  paypal_webhooks:!!(env.PAYPAL_CLIENT_ID&&env.PAYPAL_CLIENT_SECRET&&env.PAYPAL_WEBHOOK_ID),
  shopify:!!(env.SHOPIFY_API_KEY&&env.SHOPIFY_API_SECRET&&env.TOKEN_ENCRYPTION_KEY),
  scheduled_operator:!!env.NODUS_OPERATOR_SECRET,
  ai_analyst:!!env.AI
 };
 const ready=database.ok&&database.schema_ready;
 return json({status:ready?"ready":"degraded",core:{database},integrations,checked_at:new Date().toISOString()},ready?200:503);
}
