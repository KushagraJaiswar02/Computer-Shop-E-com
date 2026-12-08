# Computer Shop backend completion report

## Starting state

Work started on `codex/backend-foundation-auth` at `aba5400f9db7824240b8aecfb4e20b7ce386bc1c` (`new push`). The tracked and untracked working tree was clean. The ignored backend build, local environment and development credentials already existed. Verification used a disposable MongoDB 8.0.10 replica set on loopback port 27971 and temporary build outputs. Existing generated files and private configuration were preserved.

## Payment transitions and recovery

The authenticated order owns one durable launch. The MongoDB transaction writes the order and creates or reads its provider binding before any remote create. A distinct browser operation UUID receives a conflict. An exact retry uses the existing launch and provider order. The first transaction to create the binding owns the sole provider create call. After interruption or timeout, receipt lookup can recover the provider order. An empty result leaves the launch unresolved.

Returning Checkout parameters is a separate transaction that writes the same order and records issuance. Cancellation can win before issuance, in which case the parameters will never be issued. Once issued, the original 15-minute reservation deadline bounds the unpaid hold. Cancellation during that window returns a conflict. The existing order transaction admits capture only while the reservation is active and releases stock exactly once at expiry. A capture after release keeps its provider payment reference and enters reconciliation. No automatic fulfilment or refund follows a late capture. Authorization and failed observations leave the order unpaid. A capture cannot be overwritten by delayed states.

Payment lookup uses persisted leases and a bounded budget of ten checks per stage. Unresolved, invalid and failed lookups remain visible in the admin exceptions view. A signed webhook can still settle a later observation. A browser session can replay its original grant. Razorpay controls the already issued checkout window and its provider payment attempts. [Transition table](PAYMENT_TRANSITIONS.md)

## Refund safety

The queue and provider worker validate the capture against the owner, order, provider binding, payment ID, amount and currency. Webhook application also validates that relationship. The worker checks the provider refund history for the exact payment before creating a refund. A full refund with the expected receipt can recover a lost response. Conflicting or partial history defers the operation for staff. Creates continue to use the stable shop-order idempotency key. Operations without a provider refund ID have a ten-attempt budget, and known IDs can still be polled or updated by webhook. The provider lookup is a point-in-time read. The admin views are a local ledger, and staff should coordinate out-of-band dashboard refunds with the worker.

## Other changes

- `server/src/orders/{model,routes,service}.ts` and `server/src/payments/{records,service,razorpay}.ts` implement the launch fence, recovery, state precedence and refund checks.
- `src/features/checkout/{Checkout,Orders}.tsx` and `razorpay.ts` persist and reuse the originating operation UUID in the browser tab. `server/test/payment-lifecycle.test.mjs` checks persisted state, including the separate Node process race. The checkout browser test adds a separately authenticated browser context. The shared browser harness allows more time for the initial Vite navigation.
- `src/pages/admin/AdminCategoriesBrandsPage.tsx` reads persisted categories and supports root and child creation, name and description edits, and confirmed deletion. The server retains validation and reference enforcement. `scripts/test-admin-categories-browser.mjs` covers persistence and reference conflicts.
- `package.json`, `pnpm-lock.yaml` and `src/App.tsx` move the SPA to React Router DOM 7.18.5 and remove the v6 future flags. The prior `react-router-dom@6.30.6 → react-router@6.30.6` path had four advisories. Version 7.18.3 fixed those four and still reported three newer findings. The production audit on 7.18.5 reported zero advisories.
- `README.md`, `server/RAZORPAY.md`, `server/PAYMENT-HARDENING-DESIGN.md` and the transition table document setup and operational limits.
- `src/pages/admin/AdminSettingsPage.tsx` clarifies that demo controls affect browser data and that live admin records are server persisted.

Saved addresses, wishlists, enquiries, brand and series management, reviews, saved cards, tracking, partial refunds, settings and storefront publishing remain deferred. See the earlier feature matrix for their existing scope and persistence limits.

## Security and compatibility

The inspection covered the live-session and role gates, order ownership, Origin and CSRF guards, write quotas and the raw body webhook mount. The callback still checks the stored provider order and signature, then checks the provider payment identity and server-stored total. The webhook still authenticates the raw bytes before persisting normalized fields and deduplicates by event ID, with conflicting digests rejected. Secrets and payment credentials remain backend only. The new revision is optional for historical orders. Existing unique binding, event, payment and refund indexes remain in use.

## Verification

- Backend typecheck passed with `pnpm --filter @compshop/server typecheck`. The backend also compiled into an isolated copy using `pnpm --filter @compshop/server exec tsc -p tsconfig.json --outDir <temporary-server-dist>`.
- With `MONGODB_TEST_PORT=27971`, `node --test --test-concurrency=2 --test-reporter=tap server/test/*.test.mjs` in the isolated copy passed **92 tests, 0 failed, 0 skipped**. This included real Mongo transactions, the expired-lease worker restart simulation and synthetic Razorpay responses. An earlier fixture run failed when the test paused before the adapter read the order. The corrected fixture pauses after provider order creation and verifies that cancellation prevents issuance.
- After the final active-reservation guard, `node --test server/test/orders.test.mjs server/test/payment-lifecycle.test.mjs` passed **30 tests, 0 failed, 0 skipped** on the same replica set.
- The API suite exercised auth, session expiry and revocation, password and profile, catalog filters and reference integrity, cart revision races, checkout reservations and rollback, order ownership, admin overview/activity, product and inventory changes, order management, admin customer security and payment/refund reads.
- `pnpm exec tsc --noEmit --incremental false -p tsconfig.json` passed. `pnpm exec vite build --outDir <temporary-directory>` passed with Vite's chunk size advisory for the 616 kB main bundle.
- `pnpm audit --prod --json` reported no production advisories on the final dependency tree.
- `git diff --check` passed with Windows line ending notices. A scoped Git status confirmed that tracked `dist/` and `tsconfig.tsbuildinfo` were unchanged.

### Browser checks

With `MONGODB_TEST_PORT=27971` and `CHROMIUM_PATH` set to local Chrome, the sequential isolated run `node --test --test-concurrency=1 --test-reporter=tap scripts/test-*-browser.mjs` passed 27 of 28 tests with zero skips. The admin products test reached its final mobile assertion and failed on the old desktop-only banner expectation. After updating the test to assert the mobile navigation and persisted product row, `node --test --test-reporter=tap scripts/test-admin-products-browser.mjs` passed. All 28 cases therefore have passing results across the sequential run and targeted rerun.

Earlier parallel runs reported 9 passes and 9 failures, then 4 passes and 14 failures, with slow Vite navigation as the main failure. The category test also needed an explicit label for the parent select. The sequential run passed category creation, editing, deletion, refresh, and the referenced-parent conflict.

Authentication and session refresh, profile and order history, cart and checkout, responsive discovery, and the admin overview, activity, inventory, orders, payment, customer and category flows have browser coverage from these runs. The checkout test verifies that the second authenticated session cannot obtain a competing launch. Browser Razorpay interactions used synthetic provider responses. Real dashboard delivery, a real Test Mode refund, a production rollout, and operations drills remain unexecuted.

## External acceptance and production gates

Use an isolated Razorpay Test Mode merchant and a reachable HTTPS staging API. Set all four Razorpay environment variables on the backend and configure the webhook with the same independent secret. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `refund.created`, `refund.processed` and `refund.failed`. Make a small test purchase, close the checkout before callback and verify the signed webhook or reconciliation settles the exact order once. Repeat with a deliberate failure and confirm authorization or failure alone never settles it. Redeliver an event and verify inventory and history remain stable. Cancel a captured unshipped test order and match the full refund, receipt and processed status in Razorpay and the admin views. [Dashboard setup](https://razorpay.com/docs/webhooks/setup-edit-payments/)

Reconcile legacy bindings and historical provider refunds before introducing the new worker to a shared database. Production also requires admin bootstrap, a decision on production customer security operations, monitoring and incident ownership, backup and restore drills, and reviewed deployments. The app continues to require Test Mode credentials.

## Classification

**Backend feature development complete, but production verification remains.** Frontend work can proceed against the documented local contracts. Keep payment rollout open until staff demonstrate real Test Mode delivery and refunds, reconcile any legacy records and assign an owner to late captures and unresolved exceptions.
