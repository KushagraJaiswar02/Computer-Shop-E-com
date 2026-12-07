# Production blockers

Audit date: 2026-12-07. These are blockers to claiming production readiness based on inspected code and available verification. They are not a deployment authorization checklist.

## Must resolve before accepting real customer payments

1. **Payment launch and order-state race:** implement durable attempt/launch coordination and define how payment authorization/capture interacts with order expiry, cancellation and inventory release/consumption.
2. **Ambiguous and late outcome handling:** establish bounded retries plus an operator-visible, alerted resolution path for lost provider responses, delayed webhooks, late captures and mismatched provider records. Prove recovery through restart/failure-injection tests.
3. **Refund ledger correctness:** verify each queued refund against the exact captured provider payment and order, reconcile missing/manual provider history, and define handling of provider rejection, duplicates and eventual consistency. Partial refunds remain unsupported.
4. **External callback proof:** configure the exact public HTTPS webhook URL, secret and intended events, then demonstrate a real Test Mode event reaches the running backend, verifies, persists, and is safely redelivered. A dashboard “enabled” state or tunnel page is not proof of delivery.

## Must resolve before production operations

5. **Admin bootstrap:** provisioning is restricted to development; there is no approved production first-admin runbook in the inspected repo.
6. **Customer support security action:** suspend/reactivate endpoints are disabled in production. Establish an authorized and audited operational path if the business requires this capability.
7. **Production operations:** document and test deployment, secrets, TLS/proxy, Mongo replica set, index/schema rollout, backup/restore, rollback, incident response and recovery ownership. The checked-in Caddy config alone does not provide these controls.
8. **Monitoring and alerting:** add worker liveness/lag, payment/refund exception age, webhook acceptance/application, Mongo/session availability and provider error alerts. Sensitive values must be excluded from logs.
9. **Dependency advisories:** resolve or formally disposition the one high and three moderate production dependency advisories reported for `react-router`; verify the installed dependency tree and patched compatible release.
10. **Full verification:** current audit run did not execute Mongo-backed tests or browser tests. Require a passing replica-set suite and end-to-end browser journeys against the release candidate, including authorization, duplicate/out-of-order webhook, concurrent checkout and payment failure cases.

## Readiness status

**Not production-ready on the evidence gathered in this audit.** The report found real backend/payment foundations, but critical payment races and operational gaps remain, and production-path evidence is absent. This status does not assert a security breach or imply that existing Test Mode purchases failed.
