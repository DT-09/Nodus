import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet } from "../functions/api/health.js";

const required = [
  "users", "sessions", "tenants", "agent_policies",
  "merchant_profiles", "merchant_preferences", "merchant_feedback",
  "agent_decision_records", "sales_accounts", "sales_contacts",
  "sales_deals", "sales_activities", "sales_agent_runs",
  "sales_agent_tasks", "sales_opportunities", "sales_action_log",
  "guest_intelligence_sessions", "guest_website_assets", "website_intelligence_limits"
];

function mockDb(names = required, fail = false) {
  return {
    prepare() {
      return {
        async first() {
          if (fail) throw new Error("database unavailable");
          return { ok: 1 };
        },
        async all() {
          if (fail) throw new Error("database unavailable");
          return { results: names.map(name => ({ name })) };
        }
      };
    }
  };
}

test("health endpoint reports core readiness without exposing secret values", async () => {
  const response = await onRequestGet({
    env: {
      NODUS_DB: mockDb(),
      PAYPAL_CLIENT_ID: "id",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_PLAN_ID: "plan",
      PAYPAL_WEBHOOK_ID: "hook",
      NODUS_OPERATOR_SECRET: "operator",
      TOKEN_ENCRYPTION_KEY: "encryption",
      SHOPIFY_API_KEY: "shop",
      SHOPIFY_API_SECRET: "shop-secret",
      AI: { run: async () => ({}) }
    }
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.core.database.website_intelligence_ready, true);
  assert.equal(body.integrations.paypal_checkout, true);
  assert.equal(body.integrations.paypal_webhooks, true);
  assert.equal(body.integrations.shopify, true);
  assert.equal(body.integrations.scheduled_operator, true);
  assert.equal(body.integrations.ai_analyst, true);
  assert.equal(JSON.stringify(body).includes("secret"), false);
});

test("health endpoint marks missing schema as degraded", async () => {
  const response = await onRequestGet({ env: { NODUS_DB: mockDb(["users"]) } });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.status, "degraded");
  assert.ok(body.core.database.missing_tables.includes("sales_deals"));
  assert.equal(body.core.database.website_intelligence_ready, false);
  assert.equal(body.integrations.paypal_checkout, false);
});

test("health endpoint reports database failure without throwing", async () => {
  const response = await onRequestGet({ env: { NODUS_DB: mockDb([], true) } });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.core.database.ok, false);
});
