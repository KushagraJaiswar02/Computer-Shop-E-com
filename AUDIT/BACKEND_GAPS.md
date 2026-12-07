# Backend gaps and risks

Audit date: 2026-12-07. This is an evidence-based gap list, not a claim that every optional feature belongs in the product. Routes and current connections are itemized in [the API matrix](API_INTEGRATION_MATRIX.md).

## Critical lifecycle work

### Payment attempt and order lifecycle coordination

- A durable, owner/order-scoped attempt identity and launch lock is not present across concurrent tabs/devices.
- Provider payment attempts can outlive checkout expiry or cancellation. The code has reconciliation and exception state, but no proven automatic resolution that safely coordinates late capture, order state and reserved/consumed/released inventory.
- Define one authoritative terminal policy for failed, authorized, captured, expired and ambiguous attempts, including precedence for delayed events. Make transitions idempotent and transactionally coordinate them with order/inventory state.
- Add replica-set concurrency tests for repeated checkout/payment start, cancel vs capture, expiry vs capture, duplicate and out-of-order events, and process restart while a provider call is ambiguous.

### Provider reconciliation and refunds

- The scheduled sweeps are bounded and useful, but this audit did not establish delivery/latency guarantees, alerts, operator resolution, or recovery for every persistent ambiguous state.
- Verify reconciliation behavior against provider state with an isolated Test Mode account; prove that retries terminate or escalate, and that pagination/provider throttling cannot starve older records.
- Refund handling supports full-refund flows. Reconcile historical/manual provider refunds and mismatched/missing provider IDs before treating admin refund status as a complete ledger. Partial refunds are not implemented.
- Record and surface a stable correlation chain from shop order → provider order → every provider payment attempt → provider refund → webhook event. Never infer a successful payment from browser input.

## Production administration and security operations

- The first-admin provisioning CLI is development-only. Define a controlled production bootstrap with one-time authorization, audit trail, minimal privilege, secret handling and documented recovery before production.
- Customer suspend/reactivate routes explicitly disable themselves in production. Decide which support workflow is authorized and implement it with race-safe session revocation and auditing, or document the operational alternative.
- Ensure session-store outage, session expiry, provider unavailability, Mongo transaction errors and admin quota failures produce actionable but non-sensitive logs/metrics. Do not log raw webhook bodies, credentials, card data or session secrets.

## Missing backend capabilities (only add where product-approved)

- Saved-address CRUD/default selection: address collection/schema, strict server validation, owner-scoped CRUD/default operations, and tests. Preserve order address snapshots.
- Wishlist persistence: owner-scoped records and bounded add/remove/list API if cross-device persistence is desired.
- Product request/enquiry persistence: submission schema, validation, owner-scoped customer history, admin queue/status transitions, rate limits and abuse controls.
- Shipment tracking: shipment/carrier identifiers and event model plus trusted provider ingestion; never fabricate tracking data.
- Reviews/ratings: ownership/purchase policy, moderation and rating aggregation if approved.
- Managed promotions and homepage/settings persistence if administrators must control these across devices.
- Complete category/brand facet/count and series filtering endpoints if the catalogue requires accurate dynamic discovery.
- Saved payment method references only after confirming a supported Razorpay tokenization/consent flow. Never store PAN, CVV or raw credentials.

## Data and operational integrity

- Mongo replica-set transactions are a runtime requirement. Document supported replica configuration, index creation, migration/backfill strategy, restore testing and backup retention. Startup index creation/schema validators are not a migration/rollback plan.
- Add retention and privacy rules for payment events, customer/admin audit records, sessions and order history. Confirm TTL/index behavior in the deployed Mongo version.
- Add service health beyond database readiness: provider configuration readiness, reconciliation worker liveness/lag, queue age, webhook receipt/application lag, and operational alerts.
- No formal migrations were found for the existing collections; any future schema/index change needs a reviewed, reversible rollout plan.

## Documentation and verification

- The current README and payment design documents contain stale or conflicting statements relative to the current routes/worker. Bring setup, API contracts, environment modes, test requirements and payment lifecycle docs into agreement before handoff.
- Run the backend integration suite with a disposable Mongo replica set, including concurrency and failure injection. Current audit run skipped 12 database-backed tests.
- Exercise browser flows against the same API build and seeded test database, then repeat after refresh and in a second session. Verify authorization isolation and mobile layouts.
- Add a provider-independent reconciliation harness only for failure simulation; never let a fake success path enter customer-facing or production code.
