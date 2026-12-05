# NODUS

NODUS is a business operations agent for sales teams across commerce, B2B, SaaS and services. It turns existing sales data into evidence-backed priorities, review tasks and approval-gated follow-up drafts.

Shopify is optional. A business can begin with a CSV export from its CRM or spreadsheet.

## What works today

- Tenant-scoped accounts and authenticated workspaces.
- Native sales pipeline import from CSV.
- Deterministic pipeline analysis for stale opportunities, missing next steps and overdue close dates.
- Currency-separated pipeline totals and probability-weighted pipeline exposure.
- Evidence-backed operating plans with confidence and priority scores.
- Persistent business objectives, operating preferences and pause controls.
- Auditable agent runs, decisions, opportunities and tasks.
- Approval-gated creation of unsent follow-up drafts.
- Optional AI analyst summaries through the platform's AI binding.
- Optional Shopify read integration for store snapshots.

## Important operating boundaries

NODUS does not send customer messages, publish campaigns, alter prices, issue discounts or write changes to connected Shopify stores. Follow-up approval creates an internal draft only. External execution requires separately authorised integrations and permissions.

AI summaries are advisory. Deterministic calculations and merchant policies remain authoritative. When AI inference is unavailable, deterministic analysis continues.

The Shopify connector is optional. NODUS's native CSV pipeline and operating cycle do not require a Shopify account.

## Platform

- Cloudflare Pages Functions for the website and authenticated APIs.
- Cloudflare D1 for tenant, sales, decision and audit data.
- Cloudflare Workers AI for optional analyst summaries.
- Shopify Admin API and webhooks for the optional commerce connector.
- Rust decision-kernel research crate; the live operating runtime currently uses JavaScript.

## Deployment

The source repository is connected to Cloudflare Pages. Production operation depends on correctly configured platform bindings, database migrations and payment-provider setup. A deployment succeeding does not, by itself, prove that sign-up, agent execution or subscription activation works end to end.

## Verification

Run the repository checks:

```sh
npm run check
npm test
npm run check:migrations
npm run test:rust
```

## Source

https://github.com/DT-09/Nodus
