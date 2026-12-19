import { json } from "../_lib/db.js";

const REQUIRED_TABLES = [
  "users", "sessions", "tenants", "agent_policies",
  "merchant_profiles", "merchant_preferences", "merchant_feedback",
  "agent_decision_records", "sales_accounts", "sales_contacts",
  "sales_deals", "sales_activities", "sales_agent_runs",
  "sales_agent_tasks", "sales_opportunities", "sales_action_log",
  "guest_intelligence_sessions", "guest_website_assets", "website_intelligence_limits"
];

export async function onRequestGet({ env }) {
  let database;
  try {
    await env.NODUS_DB.prepare("SELECT 1 AS ok").first();
    const rows = await env.NODUS_DB
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all();
    const present = new Set((rows.results || []).map(row => row.name));
    const missingTables = REQUIRED_TABLES.filter(name => !present.has(name));
    database = {
      ok: true,
      schema_ready: missingTables.length === 0,
      missing_tables: missingTables,
      website_intelligence_ready: !missingTables.includes("guest_website_assets") && !missingTables.includes("guest_intelligence_sessions")
    };
  } catch {
    database = { ok: false, schema_ready: false };
  }

  const integrations = {
    paypal_checkout: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_PLAN_ID),
    paypal_webhooks: Boolean(env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && env.PAYPAL_WEBHOOK_ID),
    shopify: Boolean(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET && env.TOKEN_ENCRYPTION_KEY),
    scheduled_operator: Boolean(env.NODUS_OPERATOR_SECRET),
    ai_analyst: Boolean(env.AI && typeof env.AI.run === "function")
  };

  const ready = database.ok && database.schema_ready;
  return json({
    status: ready ? "ready" : "degraded",
    core: { database },
    integrations,
    checked_at: new Date().toISOString()
  }, ready ? 200 : 503);
}
