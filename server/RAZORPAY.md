# Razorpay Test Mode payments

## Local configuration

1. Sign in to the Razorpay Dashboard as an Owner or Admin and switch to **Test Mode**.
2. Open **Account & Settings → Website and app settings → API Keys → Generate Key**. Save the Test Key ID and Key Secret securely when displayed. If the account already uses test keys, use the existing authorized credentials to avoid rotating a shared key. [API key instructions](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/)
3. Choose a separate high-entropy webhook secret in your password manager. Keep it for the Test Mode webhook endpoint.
4. In the server's ignored `.env` file, add the four entries shown in `.env.example`. Set `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID` to the generated test ID, `RAZORPAY_KEY_SECRET` to the matching secret, and `RAZORPAY_WEBHOOK_SECRET` to the independent secret. Keep these entries in the backend environment. Restart the backend to reload configuration.
5. Select automatic payment capture in the Test Mode capture settings. An authorization alone leaves the shop order pending. [Capture settings](https://razorpay.com/blog/capture-settings-manage-failed-transactions)
6. Open **Account & Settings → Website and app settings → Webhooks → Add New Webhook**. Enter your public HTTPS staging origin followed by `/api/webhooks/razorpay`, the configured webhook secret and an alert email. Select **payment.authorized**, **payment.captured**, **payment.failed**, **refund.created**, **refund.processed** and **refund.failed**. Click **Create Webhook**. The proxy must preserve the uncompressed JSON body, signature and event ID. [Dashboard instructions](https://razorpay.com/docs/webhooks/setup-edit-payments/)

Omitting the whole group preserves reservation-only checkout in development. With `NODE_ENV=production`, checkout is refused until the group is configured. Partial or shared-secret configurations, and keys that do not match the mode, fail validation.

## Checkout and recovery

The React checkout obtains a server quote and submits the cart using its retry key. Stock reservation, order insertion and revision-conditioned cart clearing commit together. The backend claims a durable launch tied to the authenticated order and derives its amount and currency from that order. The shop UUID is the provider receipt. When a create response is lost, the backend looks up that receipt and keeps the operation unresolved if it finds nothing. It never repeats the create to escape uncertainty.

The frontend loads the official HTTPS Checkout script on demand and receives only its public key, provider order ID, INR amount and currency. No frontend environment keys are required. If staging enforces a page CSP, allow the official Checkout script and required Razorpay frames/connections. On callback the backend checks ownership, CSRF, the signature using the stored provider ID, and the amount, currency, order ID and capture status fetched from Razorpay. The page refreshes the authoritative order after dismissal, failure or verification. [Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)

A signed captured webhook can complete payment when the callback disappears. Receipt processing checks exact raw-body HMAC, stores a digest and normalized fields, and retries unfinished receipts. Browser verification and webhook processing share the internal confirmation boundary. Capture consumes reserved stock in the confirmation transaction. Shipment consumes only historical active reservations. Before Checkout parameters are issued, cancellation can release the hold. After issuance, a failure or dismissal leaves the hold intact through the reservation deadline. A capture that arrives after release creates a reconciliation record. Staff should match the provider payment and shop order and arrange the remedy.

## Cancellation and full refunds

An unpaid order cannot be cancelled once checkout details have been sent to the browser; it is released when the 15-minute hold expires. If money is captured for an order that has already closed (expired, or cancelled before the payment window opened), the capture is marked for reconciliation and a full refund is queued in the same transaction. A capture whose amount or records do not match is not refunded automatically and stays under Payment exceptions.

Eligible pre-shipment cancellations restore units and queue the full refund in one transaction. Accepted sellable whole-order returns also queue the full amount. The recovery worker sends an invariant request body with the shop UUID as the refund idempotency key. SDK 2.9.8 filters custom headers, so this request uses Razorpay's official REST endpoint. A creation acknowledgement leaves the refund pending. A later signed event or separate provider fetch establishes processed or failed status. Processed describes Razorpay's state. Partial refunds, automated handling of late captures, and replacement requests for terminal failed refunds are outside this workflow. [Refund idempotency](https://razorpay.com/docs/api/refunds/normal-refunds-idempotent/)

## Dashboard refunds and refund recovery

**Refunds made in the Razorpay Dashboard** reach the shop through the signed `refund.*` webhook events and a check with Razorpay when staff mark an order dispatched or shipped. There is no periodic poll. A full refund, or any partial refund that staff have not released, blocks received, processing, dispatched and shipped. Dispatch is refused if Razorpay cannot be reached for that check. Staff see these refunds on the payment and under Payment exceptions, and can release a partial refund for fulfilment with a recorded reason. A refund event is retried if the capture it belongs to has not been recorded yet.

If Dashboard activity changes what is still owed while a shop refund has not yet been sent, the worker checks Razorpay and then sends only the new amount under a new idempotency key, or drops the refund when nothing is owed. If the shop refund was already sent and a Dashboard refund then fails, the payment exceptions show `refund_payment_mismatch`: refund the difference in the Dashboard.

**Shop refunds that fail** are retried with a delay that doubles from one minute to six hours, for at most 16 attempts, using the same idempotency key. Rejections that cannot succeed on repetition stop sooner. Attempts, the next attempt time and the last provider error are stored and shown in the refund detail. **Escalation:** a stopped or failed refund appears under Payment exceptions. Check it in the Razorpay Dashboard, fix the cause (for example insufficient balance), then use **Retry** in the refund detail. If Razorpay will not refund it at all, the shop must pay the customer by another route and record that outside the system. No alert or email is sent, so someone must review Payment exceptions daily.

## Endpoints and records

The admin Payments and Refunds pages use read-only `GET /api/admin/payments`, `GET /api/admin/payments/:orderId`, `GET /api/admin/refunds` and `GET /api/admin/payment-exceptions`. Lists use bounded pages, optional status and UTC-date filters, and server-side sorting. A payment row represents an existing Razorpay order binding and, when present, one recorded attempt. A binding without an attempt appears as pending. Orphan attempts and refunds are surfaced through the exception view. Payment detail shows up to 100 attempts and 100 normalized webhook receipts. It excludes signatures, payloads and event digests.

The exceptions view compares stored records without calling Razorpay or changing state. Missing associations and amount, currency or provider-order conflicts are reported as recorded mismatches. Processing, reconciliation and unfinished refunds require investigation and may be transient. This view is not a complete ledger audit: it cannot establish provider-side state, verify webhook delivery, identify all duplicate references when database uniqueness constraints are absent, or detect every order with no recorded payment. Pending, requested and failed refunds require follow-up. Provider acceptance is not proof of a processed refund.

No endpoint creates an arbitrary refund. `POST /api/admin/refunds/:orderId/retry` retries an eligible queued one and `POST /api/admin/external-refunds/:refundId/allow-fulfilment` records a staff decision. Eligible pre-shipment cancellations queue the existing full-refund process through the confirmed order cancellation action, which also handles inventory. The existing sellable-return workflow is separate. Failed or uncertain provider outcomes must be investigated; the admin pages never mark a refund processed.

- Checkout preview advertises availability. Checkout returns the committed order and available provider parameters. Authenticated POSTs to `/api/orders/:id/payment` take `{ operationId }` with a UUID. Use the original checkout request UUID for the initial tab's retries. The distinct verification POST at `/api/orders/:id/payment/verify` verifies the Checkout response. Customer order detail includes payment and refund status.
- The public POST receiver at `/api/webhooks/razorpay` precedes JSON parsing. All customer payment writes use session authentication, owner scope, CSRF, origin validation and quotas.
- The staff Orders page uses `GET /api/admin/orders` and `GET /api/admin/orders/:id` for live orders, provider references, recent attempts, refund status, and timestamps. Other admin widgets can still use demonstration data.
- Payment records live outside the order so retry/event history can grow separately. `razorpayOrders` uses the shop order ID as primary key and has a unique sparse provider-order index. `razorpayPayments` keys attempts by provider payment ID and indexes shop order and recovery state. `razorpayEvents` keys signed receipts by event ID. `razorpayRefunds` keys jobs by shop order with unique payment and provider refund references. Worker indexes support bounded batch polling.
- Use a dedicated test merchant/database. Keep the credentials configured while payments and refunds are outstanding. Monitor repeated receipt failures, refund backlog and reconciliation records. The order detail view shows the latest 20 attempts.

## Test and release

From the repository root run `pnpm --filter @compshop/server run build`, then `node --test server/test/razorpay.test.mjs` for offline unit tests. Set `MONGODB_TEST_PORT` to a disposable local replica-set primary for `node --test server/test/*.test.mjs`. The harness creates and drops isolated test databases. Set `CHROMIUM_PATH` to a Chromium executable and run `node --test scripts/test-checkout-browser.mjs`. Browser tests substitute the Checkout script and SDK at the provider boundary.

Before inviting test customers, use the real Test Mode credentials on the HTTPS staging site. Match the shop order and Razorpay IDs, capture amount, failed attempt, browser-loss webhook delivery, paid cancellation and full processed refund in the Dashboard and staff Orders page. Redeliver a webhook and verify stock and refund counts stay stable.

Live Mode is supported by configuration: `RAZORPAY_MODE=live` with `rzp_live_` keys, in production only. It needs its own database, because the server refuses to start when test and live payment records would mix. The business creates the live keys and webhook, and should first repeat the staging checks above and make one small real purchase and refund.

## Group 5B safety changes and limitations

Paid cancellation or return now fails closed unless the captured Razorpay payment, provider binding, shop order, amount and INR currency match. The refund worker rechecks the relationship before sending or polling an existing refund job. Historical mismatches require manual investigation.

The payment worker periodically checks known Razorpay order payments using bounded batches, a MongoDB lease, recorded outcomes and backoff. It can recover a capture without browser or webhook delivery; a late capture remains a reconciliation exception and never consumes released inventory. Existing bindings without the new scheduling field are not automatically backfilled. Review `PAYMENT-HARDENING-DESIGN.md` for the rollout and monitoring requirements.

The [payment transition design](PAYMENT-HARDENING-DESIGN.md) describes the current launch lock, reservation deadline and recovery limits. The refund worker checks payment-specific refund history before creating a full refund. Escalate unmatched history and late captures to staff. Real provider delivery and external refund behavior require separate Test Mode verification.
