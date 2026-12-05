import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet, onRequestPost } from "../functions/api/billing.js";

function mockDb() {
  return {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.startsWith("SELECT u.id")) {
                return { id: "user-1", email: "owner@example.com", company: "Example" };
              }
              return null;
            },
            async run() { return { success: true }; }
          };
        },
        async run() { return { success: true }; }
      };
    }
  };
}

function request(method = "GET") {
  return new Request("https://nodus.example/api/billing", {
    method,
    headers: { cookie: "nodus_session=session-token" }
  });
}

test("billing remains disabled until checkout and webhook verification are configured", async () => {
  const response = await onRequestGet({
    request: request(),
    env: {
      NODUS_DB: mockDb(),
      PAYPAL_CLIENT_ID: "client",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_PLAN_ID: "plan"
    }
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.configured, false);
});

test("checkout refuses to create a subscription without webhook verification", async () => {
  const response = await onRequestPost({
    request: request("POST"),
    env: {
      NODUS_DB: mockDb(),
      PAYPAL_CLIENT_ID: "client",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_PLAN_ID: "plan"
    }
  });
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.match(body.error, /not fully configured/i);
});

test("billing reports configured only when all required provider settings exist", async () => {
  const response = await onRequestGet({
    request: request(),
    env: {
      NODUS_DB: mockDb(),
      PAYPAL_CLIENT_ID: "client",
      PAYPAL_CLIENT_SECRET: "secret",
      PAYPAL_PLAN_ID: "plan",
      PAYPAL_WEBHOOK_ID: "webhook"
    }
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.configured, true);
});
