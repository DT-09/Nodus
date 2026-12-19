# VISHN / NODUS

Vishn is the intelligence company. Nodus is its first commercial product. Nodus Uno is the current system, and Raman is Vishn's research initiative.

Vishn builds intelligence. Nodus puts that intelligence to work. Raman researches how to make it more capable, reliable and independent.

Nodus's existing business operations workspace serves sales teams across commerce, B2B, SaaS and services. It turns connected or imported sales data into evidence-backed priorities, review tasks and approval-gated follow-up drafts. Website Intelligence is the first anonymous public asset workflow: it retrieves one accessible website page, records what it can observe, and saves a temporary source-linked assessment.

Shopify is optional. A business can begin with a CSV export from its CRM or spreadsheet.

## What is implemented

- Public Website Intelligence page scans one HTTPS page, extracts title, description, headings, text excerpts and visible links, and produces bounded structural observations and rule-based recommendations.
- Guest Website Intelligence assets remain accessible for two hours and can be inspected, corrected, refreshed, versioned and exported as JSON without registration. Expired rows are removed on subsequent Website Intelligence requests; users can clear their own asset immediately.
- Retrieval limits and honest failure reports are enforced: three scans per guest IP per hour, 120 scans globally per day, one 350 KB HTML page, up to three same-host redirects and a 12 second deadline.
- Current Website Intelligence uses deterministic rules. It does not call a model, verify business claims against outside sources or claim customer outcomes.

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

Raman's R-001 to R-004 programs are plans, not completed studies. No proprietary trained model, published benchmark, paid customer or public price is claimed here. Checkout remains disabled until provider and webhook verification are configured.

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

The source repository is connected to Cloudflare Pages. The public website scan requires `NODUS_DB` and migration `0007_website_intelligence.sql`. Apply and verify all migrations before releasing a build that exposes the scan. Production operation also depends on correctly configured platform bindings and payment-provider setup. A deployment succeeding does not, by itself, prove that sign-up, agent execution or subscription activation works end to end.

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
