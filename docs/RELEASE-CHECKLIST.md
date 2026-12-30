# Release checklist

## 1. GitHub settings (manual)

`main` has no branch protection today. After `.github/workflows/ci.yml` has run once on GitHub, open **Settings → Rules → Rulesets → New branch ruleset** for `main` and turn on:

1. Require a pull request before merging, with at least one approval if a second person can review.
2. Require status checks to pass, and require branches to be up to date. Select **Types, builds and audit**, **Server tests** and **Browser tests**.
3. Block force pushes and restrict deletions.
4. Under **Bypass list**, add only the people allowed to act in an emergency. Everyone else goes through a pull request.

Under **Settings → Code security**, turn on secret scanning with push protection, and Dependabot alerts.

## 2. Hosting settings (manual)

- Set auto-deploy to **After CI Checks Pass** on every Render service that deploys this repository. `render.yaml` asks for this, but only a service managed by that Blueprint reads the file. GitHub shows deployments from two services, so check both.
- Check that the two services do not share a `MONGODB_URI`. If the second one is not needed, suspend it.
- Set the health check path to `/api/health/live`.
- Set the environment variables listed in [DEPLOYMENT.md](DEPLOYMENT.md#5-configure-production-environment-variables).
- Render's free web services cannot send SMTP traffic. Use `MAIL_PROVIDER=resend` there, or a paid plan with SMTP on port 587 or 465.
- Use a plan that does not sleep before taking real orders. Expiry, refunds and emails run on a timer inside the server.

## 3. Before the first deployment of this version

1. Back up the database and try restoring it into a separate one.
2. Set up the email provider, including its SPF and DKIM records, and set `ADMIN_NOTIFICATION_EMAILS`. **Existing customers have unconfirmed addresses, so they must confirm by email before their next order.** Without email, nobody can order.
3. Check for products priced below ₹1. They stay in the catalogue but can no longer be ordered. In `mongosh`: `db.products.find({ published: true, priceMinor: { $lt: 100 } }, { name: 1, priceMinor: 1 })`
4. Enquiry statuses change once at startup: In Review becomes Under Review, and Closed becomes Resolved.

## 4. After every deployment

1. `/api/health/live` and `/api/health` both answer 200.
2. While signed in as an administrator, open `/api/admin/connection`. `address` must be your own public address, the one a "what is my IP" site shows. If it is a proxy's address, all visitors share one rate limit: correct `TRUST_PROXY`.
3. Register a test customer, confirm the email, reset the password.
4. In Test Mode, place, pay for and cancel an order. Check the emails, the admin order page and the refund in Razorpay.
5. Send a product question and check that it appears under Enquiries and in the staff inbox.

## 5. Going live with payments

Live and test payments must not share a database, and the server refuses to start if they would. Create a new database, move the catalogue and administrators across, then set `RAZORPAY_MODE=live` with the live key, secret and webhook secret. Make one small real purchase and refund it before announcing the shop. See [RAZORPAY.md](../server/RAZORPAY.md).

## 6. The 502 errors

**Known.** The keep-awake job failed on 29 December at 22:48 UTC and on 30 December at 03:08 and 10:47 UTC. Each time it got nine 502 answers over about 90 seconds from Render's edge, not from this application. No deployment was running.

**Likely, not proven.** The process was not listening. The previous version opened no port until the database had answered and every index was ready, and it exited if the database did not answer within five seconds, so a short database outage or a cold start could look like this. This version listens first, answers 503 while it starts, retries the database, keeps idle connections open longer than the proxy does, and logs why it stopped.

**To find the cause**, with access to Render and Atlas:

1. Render → service → **Events**, at the three times above: look for "Server failed", "Out of memory", "Instance restarted" or a free-plan suspension.
2. Render → **Logs**, same times. The old version prints `API startup failed`. This version prints `startup_failed`, `uncaughtException`, `unhandledRejection`, `shutdown_forced`, `database_disconnected` and `password_memory_unavailable` (the instance is too small).
3. Render → **Metrics**: memory against the plan's limit. This version also logs `process_stats` every ten minutes. Each password check uses about 64 MiB while it runs.
4. Render → **Billing**: free instance hours left. Two free services share one allowance.
5. Atlas → **Activity feed** and **Metrics**: a paused or restarted cluster, connection limits, and whether **Network Access** allows Render's outbound addresses.

The keep-awake job is a stopgap. GitHub ran it about five times in 17 hours, not every ten minutes.

## 7. Details the business has to supply

Put shop details in `src/config/business.ts`. Anything left empty is shown on the site as a marked gap.

- Registered name, address, phone, email, opening hours, GSTIN.
- Shipping regions, charges, free-shipping threshold and delivery times. The site charges no shipping today.
- Return and refund rules, who pays return shipping, and who approves returns.
- Tax rates, HSN codes and invoice format.
- Warranty, privacy and general terms, checked by a qualified adviser.
- Final catalogue, prices and images the shop may use.
- Courier integration and tracking.
- Whether to accept backorders. They are off, and the admin option is hidden until this is decided.
