# Recommended execution plan

Audit date: 2026-12-07. Sequence is ordered by financial and operational risk, not by UI visibility. This is a recommendation only; this audit did not implement fixes.

## 1. Close payment/order lifecycle races

- Specify the allowed states and transition table for order, reservation, provider order, each payment attempt and refund.
- Add a durable server-side attempt/launch identity with owner/order binding and cross-process locking/idempotency.
- Coordinate cancellation/expiry with in-flight attempts, authorization/capture events and inventory release/consumption in Mongo transactions.
- Make ambiguous outcomes enter an explicit recoverable state; define retry bounds and operator escalation rather than silently treating uncertainty as failure/success.
- Acceptance: repeat/concurrent starts cannot create inconsistent attempts; duplicate/out-of-order events remain idempotent; late capture never silently consumes released inventory; process restart can recover from a lost provider response.

## 2. Prove payment and refund recovery in Test Mode

- Run a disposable Mongo replica set and deterministic provider stubs/failure injection for unit/integration coverage.
- Test success, failure, authorization-only, lost responses, duplicate and out-of-order webhooks, stale worker leases, provider rate limits and refund mismatch/retry.
- With human-operated Razorpay Test Mode credentials, verify one real test payment and one deliberate failure, exact webhook delivery, duplicate delivery behavior and refund state. Do not expose secrets or use live mode.
- Acceptance: persisted IDs and amounts correlate across order/payment/event/refund records; retry and operator action are documented; no fake success path exists.

## 3. Establish production operations

- Define an approved first-admin provisioning mechanism and production customer-support security workflow.
- Produce a deployment and secrets runbook, Mongo replica-set/index rollout, backup/restore and rollback plan, and incident ownership.
- Add operational signals/alerts for worker liveness/lag, unresolved payment/refund records, webhook failures and database/provider availability.
- Review and remediate or disposition the `react-router` audit advisories.
- Acceptance: restore and incident drills succeed in a production-like environment; secrets and sensitive payment data stay out of logs/client bundles.

## 4. Re-run connected customer and admin workflows

- Run backend tests with the required replica set; then execute the browser scripts against a clean seeded environment.
- Verify profile changes and session expiry; cart synchronization and checkout; order ownership and pagination; payment/refund status after refresh; all live admin modules and role boundaries.
- Check customer/admin mobile viewports and loading/empty/error states.
- Acceptance: test report names exact commands, environment, test counts and skipped cases; no browser-local fixture is mistaken for persisted data.

## 5. Complete only approved feature gaps

- If needed by product requirements, implement validated server-backed address CRUD/defaults, wishlist, request/enquiry submission/admin queue, category/brand facets, or CMS/settings persistence with ownership, authorization, audit and tests.
- Add saved payment references only after confirming provider-supported tokenization and consent. Add tracking only with a real carrier source. Defer reviews, promotions and partial refunds until policy/operations are defined.
- Acceptance: each feature has an approved requirement, API contract, persistence/retention policy, UI states and test coverage before implementation.

## Current audit evidence to carry forward

Frontend typecheck, backend typecheck, frontend production build to a fresh temporary directory, and `git diff --check` passed. Backend test command had 13 passes and 12 Mongo-dependent skips; no browser or provider delivery test was run. See the main audit report for advisories and working-tree provenance.
