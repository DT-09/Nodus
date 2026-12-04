# NODUS

NODUS is being built as a supervised, multi-tenant sales operations agent for Shopify merchants.

## Product contract

NODUS must connect merchant commerce data to measurable sales work. It is not a generic chatbot or dashboard.

### Agent loop

1. Observe: Shopify webhooks and scheduled data synchronisation.
2. Analyse: deterministic metrics plus AI-assisted diagnosis.
3. Plan: ranked opportunities, expected impact, evidence and uncertainty.
4. Authorise: enforce tenant policy and approval requirements.
5. Execute: call narrowly scoped Shopify/provider tools.
6. Verify: read back the result and record outcome.
7. Learn: compare actual outcomes with the expected result.

### Initial capabilities

- Shopify OAuth and least-privilege Admin API scopes.
- Order, product and customer data ingestion.
- Sales and retention opportunity detection.
- Campaign and customer-message drafting.
- Approval queue and bounded execution controls.
- Run history, action ledger, audit export and pause switch.
- Scheduled analysis and webhook-triggered workflows.

### Runtime

- Cloudflare Pages: public site and merchant application.
- Cloudflare Pages Functions / Workers: authenticated APIs and agent execution.
- Cloudflare D1: tenant-scoped operational records.
- Cloudflare Queues and Cron Triggers: durable background execution and recurring jobs.
- Shopify Admin GraphQL API and webhooks: commerce integration.
- Cloudflare AI binding: model inference, with deterministic policy enforcement outside the model.

## Safety and trust

- No cross-tenant reads or writes.
- No unrestricted model-generated code execution.
- Every consequential action passes a server-side policy check.
- Campaign publication, customer messaging, discounts and refunds require explicit merchant approval by default.
- Merchant can pause all automation immediately.
- Every run and action is auditable, including blocked actions and failures.
- Idempotency keys prevent duplicate webhook processing and duplicate actions.

## Required merchant inputs

- Shopify store domain and OAuth authorisation.
- Business name, timezone, currency and target markets.
- Sales goals and commercial priorities.
- Brand voice, offer rules and customer-contact policy.
- Consent/compliance settings and approved communication provider.
- Optional campaign history, product margins, inventory and customer segments.

## Development status

This repository is the source of truth. A successful Pages deployment only proves that a build was deployed; it does not prove agent workflows work. Each integration and workflow must pass automated tests and a live sandbox/store verification before being labelled operational.
