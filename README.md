# NODUS

NODUS is a Shopify sales-operations agent with a merchant workspace, a scheduled cloud runner, evidence-backed analysis and auditable approval controls.

## Product boundary

NODUS is not a chatbot. Its core loop is:

1. **Observe** Shopify orders, products and inventory through an authorised app connection.
2. **Synchronise** event-triggered and scheduled data into a tenant-scoped store snapshot.
3. **Analyse** observed metrics with deterministic calculations and AI-assisted diagnosis.
4. **Prioritise** evidence-backed commercial opportunities.
5. **Request approval** before consequential actions.
6. **Execute and verify** only through explicitly implemented, permission-checked connectors.
7. **Measure** outcomes and preserve the audit trail.

## Implemented in this repository

- Public commercial homepage (index.html).
- Merchant workspace (workspace.html) with account creation/sign-in, Shopify connection, store sync, analysis, opportunity list, approval queue, activity history and pause controls.
- Cloudflare Pages Functions for authentication, billing status, Shopify OAuth, webhook verification, store sync, AI analysis, policy and approvals.
- Encrypted Shopify offline access and refresh tokens; HMAC-verified OAuth callbacks and webhooks.
- D1 tables for users, tenants, policies, Shopify stores, sync snapshots, jobs, opportunities, agent runs, tasks, approvals and action history.
- Internal job processor protected by a rotating, non-user-facing bearer credential.
- Cloudflare Worker runner with a five-minute Cron Trigger. It calls the internal job processor; due jobs retry with backoff.
- PayPal subscription creation and webhook handling code.

## Current operational limits

- Shopify credentials are not yet present in the Pages project's production environment. OAuth cannot complete until SHOPIFY_API_KEY and SHOPIFY_API_SECRET are added.
- The initial Shopify scope set is read-only: read_orders, read_products, read_inventory. The first sync samples the latest 100 orders and 100 products and reports that coverage limit.
- Scheduled sync and AI review create opportunities and approval-gated tasks. They do not yet send customer messages, publish campaigns, issue discounts, change product prices, or edit merchant records.
- The approval endpoint records a decision. It is not an execution connector. A task must never be shown as executed unless the external system confirms it.
- PayPal code requires PAYPAL_PLAN_ID and PAYPAL_WEBHOOK_ID in production in addition to the client ID and secret.
- Customer PII and marketing permissions are intentionally not requested in the initial Shopify scope set. Customer messaging requires a consent-aware provider integration and the relevant Shopify data permissions.

## Runtime and deployment

- Cloudflare Pages: static public site and merchant workspace.
- Cloudflare Pages Functions: authenticated APIs and Shopify integration.
- Cloudflare D1: persistent merchant, integration, job and audit data.
- Cloudflare Workers: scheduled runner, every five minutes.
- Cloudflare Workers AI: structured sales analysis.
- Shopify Admin GraphQL API and webhooks: authorised commerce data.

Production Pages project: nodus-hq
Production URL: https://nodus-hq.pages.dev
Source repository: https://github.com/DT-09/Nodus

## Required production configuration

Set these in Cloudflare Pages → Settings → Variables and Secrets:

- SHOPIFY_API_KEY — Shopify app client ID.
- SHOPIFY_API_SECRET — Shopify app client secret.
- TOKEN_ENCRYPTION_KEY — high-entropy encryption secret (already present by name; verify it is populated).
- PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.
- PAYPAL_PLAN_ID — the subscription plan ID used by the checkout endpoint.
- PAYPAL_WEBHOOK_ID — the webhook ID used to verify PayPal events.

Do not paste secrets into GitHub, source files or chat. Store them only as Cloudflare secrets.

## Merchant data required

Required to start:
- Shopify store domain and merchant OAuth approval.
- Business name, currency, timezone and target markets.
- Sales objective and commercial constraints.

Needed for deeper sales operations:
- Product cost/margins and fulfilment costs.
- Inventory rules, discount ceilings and promotion exclusions.
- Brand voice and campaign guidelines.
- Marketing platform connection and consent policy before any customer communication.

## Supervision and verification

A merchant must be able to inspect:
- Store connection and granted scopes.
- Last successful sync and data coverage.
- Every agent run, input snapshot and output.
- Evidence and confidence behind each opportunity.
- Pending approvals, decisions and blocked actions.
- Job retries, failures and the global pause control.

A green deployment means the Pages build and deploy stages succeeded. It does not, by itself, prove that Shopify OAuth, a live store sync, PayPal checkout or a sales action works. Those require live integration tests against a merchant-approved test store and provider sandbox.