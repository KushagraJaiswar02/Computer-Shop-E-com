# Computer Shop payment testing summary

Prepared 4 December 2026

## Current status

Razorpay Test Mode is configured for local checkout. A successful test payment was captured in Razorpay and displayed as paid and confirmed in the shop. A separate failed test payment appeared in Razorpay, and its shop order displayed payment pending. Webhook delivery has not yet been verified in the Razorpay dashboard.

## Local setup

- The storefront has been used at http://localhost:5173 and the backend at port 3001. These services need to be running for local testing.
- A zrok public share was configured with the webhook URL `https://6iovobaxsbsz.shares.zrok.io/api/webhooks/razorpay`. Check that the share is active and still points to the backend before testing.
- The backend configuration uses `RAZORPAY_MODE=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. Credentials belong in the ignored backend environment file. The webhook secret is separate from the API key secret.
- Detailed setup and operational instructions are in `server/RAZORPAY.md`.

## Payment integration

The checkout uses the existing order and inventory reservation flow. The backend creates the Razorpay order using the stored shop order amount and currency. The frontend opens Razorpay Checkout with public payment details. The backend verifies the checkout signature and fetches provider payment details before confirming a captured payment. The webhook endpoint verifies signed events and supports repeated delivery. Payment records and event history are kept separately from the shop order.

The implementation also contains cancellation and refund handling. Those paths have not been verified in the manual tests described below.

## Development catalogue

The development database was populated with 40 product records across eight categories and all 22 existing subcategories. Of these, 39 were published and one keyboard was left unpublished for draft visibility testing. Stock levels include in-stock and sold-out examples. Product information and images were sourced from PrimeABGB.

The catalogue-only seed is insert-only and was rerun successfully without adding duplicates:

```powershell
pnpm --filter @compshop/server run seed:dev --catalogue-only
```

Catalogue API filtering, search, sorting, pagination and product detail pages were checked. The published images were also checked in the storefront on desktop and mobile layouts.

## Manual payment results

| Scenario | Razorpay dashboard | Shop order |
| --- | --- | --- |
| Successful test payment | ₹2,24,025.00, Captured | Confirmed, payment paid |
| Failed test payment | ₹49,600.00, Gateway – Technical Error | Payment pending |

The failed payment is one attempt; the order remains pending and may still have an active stock reservation until cancellation or expiry.

## Remaining checks

- Locate webhook delivery history for the configured test webhook and confirm the relevant events received a 2xx response. The dashboard history was not found during this session, so delivery remains unverified.
- Verify callback-loss recovery, duplicate webhook delivery, stock changes, cancellation and refunds if those workflows are needed for acceptance. These outcomes have not been established by the two manual tests above.
- Follow the test commands in `server/RAZORPAY.md` for automated checks. No new automated payment tests were run as part of writing this summary.

Keep Test Mode selected for further testing. The configured environment and public tunnel can change between local sessions.
