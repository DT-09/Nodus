import { schema, json, id, now, currentUser } from "../_lib/db.js";

const base = env => env.PAYPAL_ENV === "sandbox"
  ? "https://api-m.sandbox.paypal.com"
  : "https://api-m.paypal.com";

const billingReady = env => Boolean(
  env.PAYPAL_CLIENT_ID &&
  env.PAYPAL_CLIENT_SECRET &&
  env.PAYPAL_PLAN_ID &&
  env.PAYPAL_WEBHOOK_ID
);

async function token(env) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
    throw new Error("PayPal credentials are not configured for this Pages project.");
  }
  const response = await fetch(base(env) + "/v1/oauth2/token", {
    method: "POST",
    headers: {
      authorization: "Basic " + btoa(env.PAYPAL_CLIENT_ID + ":" + env.PAYPAL_CLIENT_SECRET),
      "content-type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });
  const result = await response.json();
  if (!response.ok) throw new Error("PayPal authentication failed.");
  return result.access_token;
}

export async function onRequestGet({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: "Sign in required." }, 401);

  await schema(env.NODUS_DB);
  const subscription = await env.NODUS_DB
    .prepare("SELECT status,paypal_subscription_id,updated_at FROM user_subscriptions WHERE user_id=? ORDER BY updated_at DESC LIMIT 1")
    .bind(user.id)
    .first();

  return json({ subscription: subscription || null, configured: billingReady(env) });
}

export async function onRequestPost({ request, env }) {
  const user = await currentUser(request, env);
  if (!user) return json({ error: "Sign in required." }, 401);
  if (!billingReady(env)) {
    return json({ error: "Subscription billing is not fully configured yet." }, 503);
  }

  try {
    await schema(env.NODUS_DB);
    const access = await token(env);
    const response = await fetch(base(env) + "/v1/billing/subscriptions", {
      method: "POST",
      headers: {
        authorization: "Bearer " + access,
        "content-type": "application/json",
        prefer: "return=representation"
      },
      body: JSON.stringify({
        plan_id: env.PAYPAL_PLAN_ID,
        custom_id: user.id,
        application_context: {
          brand_name: "NODUS",
          user_action: "SUBSCRIBE_NOW",
          return_url: new URL("/workspace.html?billing=success", request.url).toString(),
          cancel_url: new URL("/workspace.html?billing=cancel", request.url).toString()
        }
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error("PayPal could not create the subscription.");

    const approvalUrl = result.links?.find(link => link.rel === "approve")?.href;
    if (!approvalUrl) throw new Error("PayPal did not return an approval link.");

    await env.NODUS_DB.prepare(
      "INSERT INTO user_subscriptions(id,user_id,paypal_subscription_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?)"
    ).bind(id(), user.id, result.id, "APPROVAL_PENDING", now(), now()).run();

    return json({ approval_url: approvalUrl, subscription_id: result.id });
  } catch (error) {
    return json({ error: error.message || "Billing setup failed." }, 503);
  }
}
