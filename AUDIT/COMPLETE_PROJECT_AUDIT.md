# Comprehensive engineering audit — Computer Shop

**Audit date:** 2026-12-07  
**Scope:** Read-only architecture and integration audit; no application code, configuration, dependency, database, or generated output was changed. The only new files are the six reports under `AUDIT/`.  
**Evidence boundary:** Source and test inventory were inspected. Targeted typechecks and a backend test command were run. A live replica-set database, browser journeys, Razorpay dashboard delivery, production infrastructure, and real payment/refund operations were not exercised during this audit. A code path or existing test file is not treated as proof of passing behavior.

## Executive assessment

The project has a substantial, connected foundation: customer sessions and profile, catalogue, server-backed cart, order creation and reservation, Razorpay test-mode boundaries, webhook deduplication, payment/refund records and a broad admin surface. There is also a real server-side reconciliation worker and customer/admin ownership enforcement.

It is not ready to call complete or production-ready. Highest-risk unfinished work is payment-attempt and order-expiry coordination, operational handling of ambiguous or late provider outcomes, production-safe admin bootstrap and customer-security operations, and a current full integration run against MongoDB replica set plus browser workflows. Several visible account/admin features still use browser demo state or have no backend counterpart.

## Direct answers and inventory counts

The feature matrix contains **49 grouped inventory rows**. It records **19 Integrated**, **18 Partial**, **4 Frontend only**, **2 Disconnected**, **5 Missing**, and **1 Backend only**. These are implementation-connection classifications, not completion rates. Most Integrated rows remain marked **Unverified** because this audit did not execute the live database and browser suites. The number proven complete end-to-end by this audit is therefore **0 of 49**. That is an evidence statement, not a claim that none of the existing behavior works.

There is no objective percentage for “backend complete,” “frontend complete,” or “admin complete”: the repository has no agreed requirements denominator, feature weights, or acceptance criteria for all future product capabilities. Reporting a single percentage would imply precision the evidence does not support. Use the row-level status and critical blockers below instead. The 19/49 Integrated figure (39%) measures only the fraction of these grouped items with an identified frontend/backend connection; it must not be read as project completion.

## Architecture discovered

- **Frontend:** React, TypeScript, Vite, a shared application router, context-backed storefront state, API clients for auth/catalog/cart/orders and responsive storefront/admin components. Local demo/admin persistence still exists alongside live paths.
- **Backend:** TypeScript, Node.js, Express, Zod, MongoDB/Mongoose plus native Mongo collections. API routers share session, origin, CSRF, quota and admin-parent middleware. Razorpay operations are server-side; the public webhook receives raw bytes before JSON parsing.
- **Persistence and consistency:** Users/sessions, products/categories, carts, orders/order history and payment/event/refund collections. Checkout and inventory reservation use Mongo transactions and a replica set. Orders embed item and shipping snapshots. Payment-specific records use indexes and conditional state transitions rather than Mongoose models.
- **Deployment shape:** `deploy/Caddyfile` describes `/api` proxying and SPA fallback. Repository inspection did not identify a complete deployment orchestrator, production bootstrap runbook, monitoring/alerting configuration or backup/restore procedure.
- **Existing worktree:** There were extensive user changes before this audit, including frontend/backend implementation, tests, generated `dist` changes and `tsconfig.tsbuildinfo`. They were preserved. No branch switch, reset, stash, commit, push or deployment occurred.

## What is connected today

### Customer and storefront

Login, registration, logout/session restoration, password change and name-only profile update have backend routes. Catalogue listing/detail, search, categories, cart mutations with revision checks, checkout preview, checkout reservation, order history/detail and customer cancellation/payment initiation have traced API paths. Server-side order ownership checks and payment/refund summaries exist.

Important limitations: saved addresses are browser-only/read-only; wishlist IDs and product requests/enquiries are local demo state; saved card UI is hidden and no tokenization flow exists. Product/brand directory and gaming discovery are based on a bounded product sample; complete brand/series filters and dynamic category counts are absent. No shipment tracking API or reviews backend exists.

### Admin

Live backend integration is present for overview/activity, product publication and archive/restore, stock, orders/history, payment/refund views, payment exceptions, customer listing/details/activity/audit. Admin customer suspension/reactivation endpoints exist but are deliberately unavailable in production. Admin category/brand screens, enquiries, settings and homepage builder retain local/demo state or lack the corresponding backend routes. Some implemented server endpoints (category detail/write and admin return receipt) have no identified UI consumer.

### Payments

The backend creates provider orders from server order totals, verifies checkout signatures, verifies webhook signatures against raw request bytes, stores provider/event identifiers, recognizes duplicate webhook deliveries, tracks captured/failed/authorized attempts, queues full refunds and performs bounded reconciliation sweeps. The worker is scheduled from server startup. These are meaningful foundations, but they do not close the lifecycle risks listed below.

## Highest-risk gaps

1. **No durable payment-launch lock/attempt identity spanning tabs/devices.** Repeated starts can reach the same Razorpay order, and checkout/order expiration or cancellation can race an unresolved provider payment. A late capture can enter reconciliation without a safe automatic stock/order resolution.
2. **Ambiguous provider states require an operational path.** Reconciliation is bounded and retries transient records, but there is no demonstrated operator resolution workflow with alerts, documented service-level expectations, or proven test-mode webhook delivery. A configured Razorpay webhook URL is not evidence that an event reached and was applied by this local instance.
3. **Production operational readiness is incomplete.** Admin provisioning is restricted to development. Customer suspension/reactivation is disabled in production. Deployment orchestration, backup/restore, monitoring, alerting, and a production runbook were not found in the inspected repository.
4. **Dependency audit:** `pnpm audit --prod --json` reported four advisories in `react-router` (one high and three moderate). No dependency was changed. See [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87), [GHSA-wrjc-x8rr-h8h6](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6), [GHSA-337j-9hxr-rhxg](https://github.com/advisories/GHSA-337j-9hxr-rhxg), and [GHSA-7m2v-44vx-v55w](https://github.com/advisories/GHSA-7m2v-44vx-v55w). Confirm affected installed versions and a compatible patched upgrade before remediation.
5. **Current integration evidence is incomplete.** During this audit, the backend suite reported 25 tests: 13 passed and 12 skipped because the Mongo test port/environment was not configured. Browser tests and webhook delivery were not run. Existing tests are useful evidence of test coverage, not passing results for this checkout.

## Checks executed

- Frontend TypeScript: `pnpm exec tsc --noEmit --incremental false -p tsconfig.json` — passed.
- Backend TypeScript: `pnpm --filter @compshop/server typecheck` — passed.
- Backend tests: from `server`, `node --test --test-concurrency=1 test/*.test.mjs` — 25 total, 13 passed, 12 skipped, 0 failed. Mongo-backed cases skipped because the Mongo test environment was unset.
- Dependency audit: `pnpm audit --prod --json` — four advisories (one high, three moderate), all associated with `react-router`.
- Frontend production build: `pnpm exec vite build --outDir <fresh-temp-directory>` — passed; the existing `dist/` was not touched. Vite emitted its existing large-chunk advisory (one JavaScript chunk is about 597 kB minified).
- Whitespace check: `git diff --check` — passed. Git printed line-ending conversion notices for several already-modified files; no whitespace errors were reported.

## Recommendations

Use [the execution plan](RECOMMENDED_EXECUTION_PLAN.md) to sequence work. Resolve payment/order lifecycle races and define operator recovery before enabling real customer payments; establish production bootstrap and operations; then run replica-set concurrency tests and real browser flows in a controlled test environment. Follow with the remaining local-only admin/customer functions only where they are product requirements. Do not add saved cards, tracking, reviews, promotions or CMS solely to increase feature counts.

## Report index

- [Feature completion matrix](FEATURE_COMPLETION_MATRIX.md)
- [API integration matrix](API_INTEGRATION_MATRIX.md)
- [Backend gaps](BACKEND_GAPS.md)
- [Frontend gaps](FRONTEND_GAPS.md)
- [Production blockers](PRODUCTION_BLOCKERS.md)
- [Recommended execution plan](RECOMMENDED_EXECUTION_PLAN.md)
