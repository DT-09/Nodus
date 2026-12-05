# NODUS

NODUS is an independently engineered autonomous sales-operations system for businesses across commerce, B2B, SaaS and services. Shopify is one optional connector, not the product boundary. Its product objective is to understand each merchant's business, identify the work that matters, execute only within explicit permissions, verify outcomes and adapt to feedback without requiring repeated instructions.

## Engineering principles

- NODUS owns its orchestration, merchant memory, decision policies, execution contracts, evaluation and supervision.
- No third-party agent framework or external agent is required to make core decisions.
- Deterministic calculations and policy enforcement are implemented in application code, not delegated to an LLM.
- Model inference is an optional reasoning capability, not the authority for permissions, financial arithmetic or execution truth.
- External commerce systems still require their supported APIs for reading or changing merchant data.
- No action is reported as executed until its external result is verified.

## Current implementation

- Public commercial homepage and multi-industry merchant workspace.\n- Native tenant-scoped sales CRM with CSV pipeline ingestion for businesses that do not use Shopify.\n- Pipeline intelligence for stale opportunities and missing next steps.\n- Approval-gated creation of unsent follow-up drafts, stored as auditable workspace activities.\n- Optional Cloudflare Workers AI analyst brief using schema-constrained JSON; AI insights cannot authorise actions or override deterministic policy.
- Authentication, tenant foundation and Shopify OAuth/webhook integration.
- Encrypted expiring Shopify offline credentials.
- Scheduled store synchronisation and D1 snapshots.
- Native deterministic sales signal engine with evidence, confidence, objective relevance and priority scoring.
- Merchant context API: persistent business objectives, constraints, brand guidance, timezone and currency.
- Feedback API: corrections, preferences, ratings and feedback history.
- Explicit merchant preferences stored separately from inferred context.
- Autonomous operating-cycle endpoint that creates deduplicated, evidence-backed opportunities, tasks and decision records from the latest snapshot.
- Global pause and merchant action policies.
- Rust decision-kernel crate for deterministic scoring and policy primitives.
- Automated JavaScript syntax, Node test, SQL migration and Rust test commands.

## Native decision engine

The current engine is deliberately conservative. It detects signals supported by the synchronised data, including inventory risks, discount intensity and incomplete data coverage. It produces review tasks and records why a decision was made. It does not fabricate margin, customer behaviour, conversion or revenue impact.

The Rust crate contains tested decision primitives. The live Cloudflare Pages runtime currently executes the JavaScript implementation; the Rust crate is not yet compiled to WebAssembly or linked into production. That integration is a separate engineering step and must be benchmarked before replacing the working runtime.

## Current operational limits

- Shopify production credentials must be configured before OAuth can be tested with a live store.
- Initial Shopify scopes are read-only: read_orders, read_products, read_inventory.\n- Native CSV pipeline import is available for non-Shopify businesses; CSV ingestion is not a substitute for live CRM synchronisation.
- Initial sync samples up to 100 orders and 100 products and reports pagination limits.
- The native operating cycle analyses imported CRM pipeline records and connected Shopify snapshots, then creates evidence-backed opportunities and review tasks. Pipeline forecasts keep currencies separate and weight deal amounts by recorded probability. Unknown deal values and missing probabilities are surfaced rather than silently treated as known.
- Approved CRM follow-up work creates an unsent draft in the workspace; it does not send messages. The system does not publish campaigns, change prices, issue discounts or mutate Shopify records.
- The approval endpoint can create and verify an internal follow-up draft. External CRM write actions, email delivery and campaign execution still require dedicated, permission-scoped integrations.
- Customer messaging requires consent-aware integrations and applicable protected-data permissions.
- PayPal production configuration requires client credentials, a billing plan ID and webhook ID. These are not currently configured in the production Pages environment.
- The adaptive-agent and native CRM schema must be present in production D1 before context, feedback and operating-cycle endpoints can run.

## Runtime and deployment

- Cloudflare Pages and Pages Functions: website and authenticated APIs.
- Cloudflare D1: merchant, integration, memory, feedback, decision and audit records.
- Cloudflare Worker: scheduled runner endpoint exists, but a deployed scheduled trigger and non-empty operator secret are required before recurring execution is operational.
- Shopify Admin GraphQL API and webhooks: authorised commerce connectivity.
- Rust: native decision-kernel research and tested policy primitives.
- TypeScript/JavaScript: current deployed application and operating engine.

Production Pages project: nodus-hq  
Production URL: https://nodus-hq.pages.dev  
Source repository: https://github.com/DT-09/Nodus

## Required production configuration

Configure secrets in Cloudflare, never in source control:

- SHOPIFY_API_KEY
- SHOPIFY_API_SECRET
- TOKEN_ENCRYPTION_KEY
- PAYPAL_CLIENT_ID
- PAYPAL_CLIENT_SECRET
- PAYPAL_PLAN_ID
- PAYPAL_WEBHOOK_ID

## Supervision

Merchants must be able to inspect the connected store, data coverage, context and preferences, feedback history, agent runs, decision evidence, pending approvals, failed jobs and pause state.

A successful deployment is not proof of a successful live integration. Production readiness requires a merchant-approved test store and end-to-end verification of synchronisation, analysis, permissions, execution and read-back.
