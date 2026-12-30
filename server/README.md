# Computer Shop API

## Checkout and orders

Authenticated customers review `GET /api/checkout/preview`, then submit `POST /api/checkout` with the quote fingerprint, a UUID checkout request ID, `paymentMethod: "online"`, and a shipping address (fullName, street, city, state, postalCode, phone). Online is the only accepted method for new orders. Writes use the existing session, Origin and CSRF contract. All amounts are INR paise. The current total is the merchandise subtotal. Shipping charges, additional taxes and discounts require an approved pricing rule.

The account must have a confirmed email address (403 otherwise). After three unpaid orders lapse within 24 hours an account waits 15, then 60, then 360 minutes before it can hold stock again; paying clears the count. One network can hold ten unpaid orders at once. Prices below one rupee cannot be saved, published or ordered.

Keep the same request ID and payload across timeouts. Creation returns 201 and an exact replay returns 200. Reusing the ID with changed input, submitting a stale quote, or requesting unavailable stock returns 409. A successful transaction stores immutable line snapshots, holds the units, writes audit events and clears the matching cart revision.

Customer routes include `GET /api/orders?page=1&limit=20`, `GET /api/orders/:id`, and `POST /api/orders/:id/cancel`. Admins can list and read orders under `/api/admin/orders` and PATCH `/:id/status` there with an action of processing, shipped or delivered. List limits are 1â€“100.

Online orders start pending payment with a 15-minute inventory hold. They cannot enter fulfilment until a future trusted payment provider confirms payment. A paid order moves through processing, shipped and delivered. Pre-dispatch cancellation returns stock once, including for an archived product. After dispatch, an admin who has received and inspected the entire order can POST to `/api/admin/orders/:id/returns` with `receivedInSellableCondition: true` and a reason of `refused_delivery` or `customer_return`. This restocks once. Refund reconciliation remains separate.

Online orders await payment for 15 minutes. The server starts an expiry sweep on startup and scans batches of up to 50 every 30 seconds. Multiple instances can run concurrently. Release and audit commit together. Monitor structured order_expiry_failed and order_expiry_scan_failed errors. Investigate persistent counter mismatches before repairing inventory. There is no active-order TTL.

Without Razorpay settings, development checkout creates a pending order and holds stock without collecting money, and production checkout is refused. A verified timely payment confirms the order while keeping inventory reserved until shipping. Existing historical COD orders remain readable; new COD orders are rejected.

This Node.js 22.18+ API uses a MongoDB replica set for accounts, sessions, request quotas and the catalogue. Run `pnpm install` from the repository root. For local development, copy `server/.env.example` to `server/.env` and use the included command to generate an independent 32-byte hex session secret.

```sh
pnpm --filter @compshop/server build
pnpm --filter @compshop/server start
```

## Browser integration

Use relative paths under `/api` and `credentials: 'same-origin'` on requests and `Content-Type: application/json` for JSON bodies. The browser supplies the Origin header on unsafe requests.

| Method and path | Input | Success |
| --- | --- | --- |
| POST /api/auth/csrf | Empty body or `{}`, header `X-CSRF-Bootstrap: 1` | 200, `{ csrfToken }` and session cookie |
| POST /api/auth/register | `{ name, email, password }` | 201, `{ user }`. Login separately. |
| POST /api/auth/login | `{ email, password }` | 200, `{ user, csrfToken }` and replacement session cookie |
| GET /api/auth/me | Session cookie | 200, `{ user }`, or 401 |
| POST /api/auth/logout | Empty body or `{}` | 204, cookie cleared |
| POST /api/auth/verify-email/send, /api/auth/verify-email | `{}`, then `{ code }` | 202, then 200 `{ user }` |
| POST /api/auth/forgot-password, /api/auth/reset-password | `{ email }`, then `{ email, code, newPassword }` | 202, then 204. Same answer for unknown addresses. |
| POST /api/auth/admin-recovery/start, /complete | `{ email }`, then `{ email, code, secondFactor, newPassword }` | 202, then 204. Administrators only. |
| PATCH /api/auth/change-password | `{ currentPassword, newPassword }` | 204, all earlier logins revoked |
| GET /api/health | None | 200 when connected, 503 when disconnected |

Bootstrap before registration or login. Keep the CSRF token in memory and send it in `X-CSRF-Token` on every subsequent POST, PATCH or DELETE except bootstrap. Bootstrap can retrieve a session's token after a page reload. Login replaces the token and cookie. Use `/me` to restore the public user. After logout or a password change, discard the token and bootstrap again before signing in.

Public users contain only `id`, `name`, `email`, `role`, `isActive` and `emailVerified`. Registration trims names (2 to 80 characters), normalizes email, and accepts passwords of 15 to 128 characters. Unexpected fields and invalid inputs return 400. Duplicate registration returns 409. Incorrect passwords, unknown emails and inactive accounts receive the same login failure (401). Origin, CSRF, insecure production transport and incorrect current-password failures return 403. Quota exhaustion returns 429 with Retry-After in seconds. Error bodies use `{ error }`.

## Sessions and writes

The default idle timeout is eight hours. Activity renews the browser cookie and MongoDB expiry together. There is no absolute lifetime cap. Sessions carry a CSRF token and, after login, a user ID and keyed credential tag. Protected requests check the current account and tag. Password changes atomically compare the previous hash before replacing it. The new hash invalidates all old tags immediately. Cleanup removes sessions for the superseded credential. A stale record written after cleanup cannot authorize another request.

Passwords use Argon2id with 64 MiB memory, three iterations and one lane. Controllers use validated account-service operations and explicit public-field allowlists. Before changing the user validator, startup scans for incompatible records and fails closed. Stop writers and back up the database before migration. Normalize and deduplicate email, trim names and repair invalid records via an approved offline migration. Imported hashes must use Argon2id v19, 64 MiB, three iterations, one or four lanes, a 16-byte salt and a 32-byte hash. Re-enroll credentials with unsupported formats. New hashes use one lane.

MongoDB-backed fixed-window quotas allow 30 login attempts per client IP per 15 minutes, with further per-account throttling and verification described in [LOGIN-PROTECTION.md](LOGIN-PROTECTION.md), 20 checkout submissions per user per 15 minutes, five enquiries per IP per hour, five registrations per IP per hour, 60 CSRF bootstraps per IP per five minutes, and 10 password changes per user per 15 minutes. Both successful and failed attempts consume quota. Counter keys are keyed digests. IPv6 quotas group addresses by /64. Each process admits two concurrent Argon2 jobs and returns 503 when busy. A local benchmark measured 167 ms and 107 MiB process peak RSS for one hash, and 215 ms and 171 MiB for two simultaneous hashes. Measure on production hardware before scaling the worker count; rate limits expire at the fixed-window boundary.

## Deployment

Build the storefront at the repository root and the backend workspace separately. Run Express on loopback port 3001. Caddy serves the built storefront directly with SPA fallback and forwards /api and /api/* to Express. Use the checked-in deploy/Caddyfile with SHOP_HOST set to the public DNS name and SHOP_DIST to the absolute frontend dist directory. Supply DNS, persistent Caddy certificate storage and reachable HTTPS ingress. The health probe is GET /api/health. In development Vite forwards relative /api requests to local Express. Explicit credentialed CORS is available only outside production, including Retry-After for cross-origin development tooling.

Set NODE_ENV=production, FRONTEND_ORIGINS to the single public HTTPS origin, TRUST_PROXY=127.0.0.1, an independent random SESSION_SECRET, and MONGODB_URI with an explicit database name. Caddy terminates TLS and sets forwarding headers. Keep direct backend ingress private. The host-only production cookie uses Secure, HttpOnly, Path=/ and SameSite=Lax. Keep session-bound tokens and Origin checks on writes.

Use a MongoDB replica set with a journaled voting majority. Reads select the primary with majority read concern by default. Session retrieval and the final single-account identity check use linearizable reads with a five-second deadline. Security-sensitive writes request majority acknowledgement and journaling with a five-second write-concern timeout. Incompatible URI settings fail startup. Remote MongoDB requires verified TLS; the direct literal loopback exception is for local development and tests. During elections requests may fail or time out. An ambiguous write acknowledgement requires reconciliation; confirm login state or try signing in with the new password before repeating a change. A request already authorized can finish as revocation commits. Login rechecks the credential after saving and before emitting success. Subsequent protected requests revalidate it. After a committed password change, cleanup retries once and the TTL index eventually removes unreachable rows. All renewals require a live stored BSON date evaluated by MongoDB.

The application database user needs CRUD, collection creation, collMod and index management on its dedicated database. Keep DEBUG, NODE_DEBUG and MongoDB command logging disabled. Redact Cookie, Set-Cookie, CSRF headers, authorization data and request/response bodies in proxy and telemetry logs. Secret rotation invalidates existing sessions. Configure edge request limits and size Argon2 capacity for the deployment.

## Verification

```sh
pnpm --filter @compshop/server typecheck
pnpm --filter @compshop/server test
```

For CI and release verification, set MONGODB_TEST_PORT to the primary port of a disposable local MongoDB test replica set and run `pnpm --filter @compshop/server test:live`. This command requires the port. Integration tests use unique loopback databases and register cleanup before setup. The ordinary test command supports unit-only verification when a database is unavailable.

## Catalogue and inventory

### Customer suspension security foundation

The development/test-only `POST /api/admin/customer-security/:id/suspend` and `POST /api/admin/customer-security/:id/reactivate` operations require an authenticated active administrator, the existing Origin and CSRF protections, and a non-empty `reason`. They only operate on customer accounts. The routes return 404 in production. No customer-management interface is provided by these operations.

Each new customer has a random `securityVersion`. The existing credential tag includes that version as well as the password hash. A status transition rotates the version, changes `isActive`, deletes matching stored sessions and inserts a minimal `customerSecurityAudit` record in one MongoDB transaction. Requests reload the active user and verify the tag, so a session written after the deletion cannot authenticate with an earlier version. Reactivation rotates the version again. A login saves a session and then reloads the user before responding; if suspension commits before that check, the login fails. If suspension commits later, future authenticated requests reject its old tag. A request already authorized before suspension can finish.

For accounts created before this version existed, authenticated sessions without the new tag are rejected. After a correct password, login conditionally initializes a missing version only while the account is active and the password hash is unchanged. A missing or malformed version never authenticates a stored session. An initialization race can require a login retry. The database validator permits a missing version for legacy accounts and rejects malformed stored versions. Restarting with this change signs existing users out on their next authenticated request. Session documents encoded in an older string format may survive the deletion until expiry, but their old credential tags cannot authorize requests.

Audit records contain the actor ID, target ID, action, reason, previous and new active flags, and timestamp. A repeated request for the current status returns `changed: false` and creates no additional audit record. These endpoints are disabled in production pending a reviewed operational rollout and account-management UI.

### Admin customer views

Admin-only `GET /api/admin/customers` supports paginated name, email or exact customer ID search, active/suspended and UTC registration-date filters, and name/date sorting. `GET /api/admin/customers/:id` returns the customer and financial summary; `/:id/activity` and `/:id/audit` return bounded pages. Administrator accounts are excluded. Customer status controls call the security endpoints above and remain disabled in production.

The summary counts all orders and separately counts paid delivered orders. Captured totals include only a captured payment attempt whose ID matches the order's stored payment reference and whose order, amount and currency match. This includes captured payments on cancelled orders. Refunded totals include only processed full refunds matching the same order and payment reference. Net captured is captured less processed refunds; it is not a revenue figure. Pending orders and failed attempts are excluded. Paid orders without a matching captured record and processed refunds without a matching captured record increment `incompleteCount`; the displayed totals are then incomplete. Unlinked provider captures and historical records without sufficient identifiers cannot be reliably attributed and are excluded. Customer order activity shows order total, matching capture, processed refund and pending order amount separately.

### Admin order operations

`GET /api/admin/orders` supports server-side `q`, `status`, `paymentStatus`, `from`, `to`, `sort`, `page` and `limit`. Date filters are inclusive calendar days in India (Asia/Kolkata). Stored times are UTC. Customer email comes from the current account record; purchased items and delivery addresses come from the order snapshot. Email or account data may be unavailable for historical records. Search uses bounded queries and can reject overly broad email matches.

Admin order detail includes payment attempts and refund state. `GET /api/admin/orders/:id/history` provides paginated order and refund transition events. New events are committed with the associated transactional order or refund change; historical orders are not backfilled. Admins can PATCH `/:id/status` only through the existing fulfilment state machine and can POST `/:id/cancel` with a reason for pre-shipment orders. Paid admin cancellation requires a matching captured Razorpay attempt and queues the existing full-refund workflow. A queued or pending refund is not a processed refund. Shipped and delivered orders follow the separate sellable-return workflow.

### Development seed data

Use only the checked-in local `server/.env` configured with `NODE_ENV=development` and the explicit `compshop_dev` database. Run `pnpm --filter @compshop/server seed:dev` to import the storefront categories if needed, insert 20 DEV-prefixed sample products, and create two new customer accounts through the existing Argon2id registration service. Existing DEV products retain their stock and creation time on reruns. Other products and every existing user are left untouched.

The seed writes customer credentials once to ignored local file `server/.dev-credentials.json`, with owner-only file permissions where supported. Read that file locally to sign in as Customer A or Customer B. Keep it private. If it is lost after the accounts exist, the seed refuses to reset their passwords. Use the authenticated password-change flow for a customer account.

### First development administrator

The database owner can create a dedicated first administrator using a local CLI. The CLI requires `NODE_ENV=development`, a replica-set database explicitly named `compshop_dev`, and `ADMIN_CONFIRM_DATABASE=compshop_dev`. The database named `test` used by the catalogue-only seed is not accepted. Configure `MONGODB_URI`, `SESSION_SECRET` and `FRONTEND_ORIGINS` in the ignored server `.env` as described above. Confirm the connection points to the intended development deployment before running the command.

From the repository root, in a private PowerShell session, run:

```powershell
pnpm --filter @compshop/server run build
$env:ADMIN_CONFIRM_DATABASE = 'compshop_dev'
$env:ADMIN_NAME = Read-Host 'Administrator name'
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
$secureAdminPassword = Read-Host 'Administrator password (at least 15 characters)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secureAdminPassword).Password
try { pnpm --filter @compshop/server run provision:admin }
finally { Remove-Item Env:ADMIN_PASSWORD, Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_CONFIRM_DATABASE -ErrorAction SilentlyContinue; $secureAdminPassword = $null }
```

The password is not echoed and is passed through the child process environment. Do not use a shared machine or shell session for this operation. Choose a unique strong password and store it in a password manager. The CLI prints the new account ID and email on success. Sign in through the normal login page and open `/admin`; the backend checks the current role on each request. No customer is promoted. An existing email or administrator causes the operation to fail. A durable guard also prevents a second run after the first creation, including concurrent runs. The seed never creates an administrator.

If credentials are lost, use the authenticated password-change flow when an active session and current password are available. Otherwise use Administrator recovery on the website, or `reset:admin-password` on the server; this CLI does not reset or replace accounts.

### Production provisioning design

The development CLI deliberately rejects production. Before a production rollout, the owner must authorize and review a separate production-only operational procedure on a trusted host with narrowly scoped database access and verified connection details. It should create a dedicated new account with the same registration validation and Argon2id hashing, enforce first-admin uniqueness transactionally, and write an audit record. Deliver the generated strong credential through an approved password manager or secure channel and require a password change after first login. Verify the account ID and role through an owner-controlled database query that excludes password hashes, then verify login and an authorized admin API request. No production provisioning or lost-credential recovery tool is currently provided; both require implementation and review before production use.

Every product description and specification is labeled illustrative. Product image references reuse a stable Unsplash image already used by the category dataset. Controlled cases are `DEV-STOCK-002` (published, 20 units), `DEV-STOCK-003` (published, 1 unit), `DEV-STOCK-004` (published, 0 units), and `DEV-STOCK-001` (unpublished, 20 units).

Build the server, provision its replica set and run `pnpm --filter @compshop/server seed:categories` once per database. This transaction imports the storefront's existing eight categories and 22 subcategories from `src/data/catalogCategories.json`, preserves their identifiers and order, and records completion. Re-running the command preserves subsequent edits and deletions. Conflicting existing identities abort the migration. Package the JSON file at its repository-relative path for the import. Product fixtures and browser-local stock are demonstration data. A fresh database starts without products.

### Public endpoints

| Method and path | Result |
| --- | --- |
| GET /api/products | `{ products, total, page, limit }`. Only published, unarchived items. |
| GET /api/products/:slug | `{ product }`. Missing, unpublished and archived items return 404. |
| GET /api/categories | `{ categories }`. Ordered roots with nested subcategories. |
| GET /api/categories/:slug | `{ category }`. Accepts a root or child slug. |

Product lists accept `q` (literal search), `category`, `subcategory`, comma-separated `brand`, `inStock`, `deal`, `minPrice`, `maxPrice`, `sort`, `page` and `limit`. Search covers name, SKU, brand, category, series, short description and technical attributes. Sorting supports featured, newest, price-asc, price-desc and discount with a stable slug tie-breaker. Default page size is 24, maximum 100. URL price bounds use decimal rupees with up to two decimal places, matching the existing shop URLs. The server converts them to integer paise. Invalid filters return 400.

Product DTOs include stable id and slug, name, SKU, brand and category identifiers and display names, optional subcategory and series, INR currency, integer priceMinor and originalPriceMinor, calculated discountPercent, stock and derived stockStatus, descriptions, images, technical attributes, warrantyMonths, isFeatured and createdAt. Future frontend integration should format paise as rupees. The existing product interface uses rupees. Product images accept a site-relative path or HTTPS URL. Reviews, ratings, expiring promotions, product variants and compatibility recommendations remain separate from this contract.

### Admin endpoints

Admin requests use the same cookie, Origin and CSRF contract as authentication. The server loads the active user's current role for every admin request. Anonymous callers receive 401 and customers receive 403. Provisioning administrator accounts is outside this API.

| Method and path | Input | Success |
| --- | --- | --- |
| GET /api/admin/products | Public listing filters | Same envelope, includes drafts, archived products and their status flags |
| GET /api/admin/products/:slug | None | `{ product }` with admin status flags |
| POST /api/admin/products | slug, name, sku, brandId, brandName, categoryId, priceMinor and optional product metadata | 201 `{ slug }`, initially unpublished with zero stock |
| PATCH /api/admin/products/:slug | Non-empty subset of editable product metadata | 204 |
| PATCH /api/admin/products/:slug/publication | `{ published: boolean }` | 204 |
| DELETE /api/admin/products/:slug | Empty | 204, archives the product and preserves its references |
| POST /api/admin/products/:slug/stock | `{ adjustmentId, delta, reason }` | 200 `{ adjustmentId, stock }` |
| POST /api/admin/categories | slug, name, optional parentId and metadata | 201 `{ category }` |
| PATCH /api/admin/categories/:slug | Name, description, image, iconName, featuredTechSpecs or order | 200 `{ category }` |
| DELETE /api/admin/categories/:slug | Empty | 204, or 409 while referenced by a child or any product |

Editable product fields are name, sku, brandId, brandName, categoryId, subcategoryId, series, priceMinor, originalPriceMinor, shortDescription, description, images, attributes, warrantyMonths, isFeatured and allowBackorder. Slugs are immutable. SKU uniqueness is case-insensitive through normalization. Prices range from zero through 10 billion paise. Stock status is derived from quantity, with low stock below five units and optional backorder at zero. Category nesting is limited to one child level. A root or child slug is globally unique. Siblings have unique names ignoring case.

Each admin mutation and its audit event commit in the same transaction. Audit records contain actor, action, target, time, changed field names and stock movement details, as applicable. Product assignments write the referenced category rows in the transaction so a simultaneous category deletion conflicts and retries. Archived products retain their SKU and category references.

The admin product list additionally accepts `publication=published|draft|archived` and `stock=in|low|out`. Low stock means one through four available units. Admin product responses include reserved units and `updatedAt`. A product PATCH may include `expectedUpdatedAt` from a previous admin read; the server returns 409 if the product has changed. Creation starts as an unpublished product with zero stock. The admin UI uses the existing idempotent stock adjustment and publication endpoints for requested initial stock and publication, and reports partial completion if either later step fails. Archived products cannot currently be restored through the API.

The admin inventory pages use the catalogue list and `POST /api/admin/products/:slug/stock`. They support `stock=attention` for available stock below five and `sort=stock-asc|stock-desc`. `GET /api/admin/products/:slug/stock/history?page=1&limit=20` returns a bounded list of inventory movements. New adjustments and order movements record available and reserved balances before and after the change in the same transaction as the inventory update. Older audit records may lack these fields and are returned with null values. `inventoryUpdatedAt` is the time of the latest recorded movement, or null when no movement was recorded. The low-stock threshold is the existing fixed rule of fewer than five available units; there is no per-product threshold configuration.

Stock changes use a bounded conditional increment, from zero through one million units. The UUID adjustmentId makes a retry return the original committed result. Use a new UUID for a new movement. Reasons are delivery, correction, damage or return. Reusing an identifier with a different request or exceeding the stock bounds returns 409. An audit-write failure rolls back the stock change. Reuse this service for future inventory operations. Product metadata updates never set stock directly.

### Storefront catalogue integration

The desktop and mobile storefronts use the public product and category endpoints. Run the category seed once against the intended database. An empty product list is valid until a product is published. Browser tests use a separate, disposable local replica set via `MONGODB_TEST_PORT` and Chromium via `CHROMIUM_PATH`. From the repository root run `pnpm test:catalog:browser`.

The browser uses the public slug as its product ID and converts integer paise to rupees for display. Cart reads and writes resolve current catalogue data on the server. Legacy browser baskets are ignored.

The admin preview still reads and writes browser storage. Connecting it will require authenticated admin reads (including unpublished products), CSRF-protected writes, integer paise inputs, separate publication actions and idempotent stock adjustments. The public catalogue service exposes reads only.

### Customer cart

All cart routes require a live authenticated account. Mutations also require the existing trusted Origin and session CSRF token. The API derives ownership from the session. Query parameters and extra body fields are rejected.

| Method | Path | JSON body | Effect |
| --- | --- | --- | --- |
| GET | /api/cart | none | Read current cart |
| POST | /api/cart/items | `{ "productId": "product-slug", "quantity": 1, "expectedRevision": 0 }` | Increment an existing line or add a line |
| PATCH | /api/cart/items/:productId | `{ "quantity": 2, "expectedRevision": 1 }` | Set the absolute quantity of an existing line |
| DELETE | /api/cart/items/:productId | `{ "expectedRevision": 1 }` | Remove a line, including a deleted product |
| DELETE | /api/cart | `{ "expectedRevision": 1 }` | Clear the owner's cart |

Success returns HTTP 200 with `{revision, currency, items, subtotalMinor, savingsMinor}`. Each item contains productId, quantity, public product details (null if unavailable), issue, lineTotalMinor, observedPriceMinor and priceChanged. All monetary fields with a Minor suffix are integer paise. Short-stock, hidden, archived and deleted lines remain removable and contribute zero to totals. A quantity change acknowledges the current price. Backorders require future checkout policy and cannot bypass stock checks. GET on a new account returns an empty cart without a write.

The carts collection uses the account ID as its unique primary key. Its validator caps a cart at 100 distinct slugs and quantity at 99 per slug. Each line stores only its slug, quantity and the price the server last observed during an accepted edit. Each document has creation and update timestamps and a revision. Every cart HTTP mutation supplies expectedRevision from the last cart response. The server atomically compares it for all writes including clear and returns 409 on a stale request. A missing cart has revision 0. Repeated increments with the same revision cannot both apply; clients must refresh and review before retrying. Cart reads and writes never alter inventory. A stock or price change may take effect immediately after validation.

The browser reloads the cart on login, refresh, tab activation and same-origin cart notifications. A failed mutation can have an ambiguous outcome if its response was lost. Refresh reads the server cart before the customer decides whether to submit again. Legacy browser cart contents are never imported. Checkout links remain disabled until a server checkout exists.

### Future checkout reservations

At checkout, re-read the authenticated cart, products, publication state and integer prices. Require confirmation of changed prices. In a transaction, conditionally claim available units for every line and record an expiring pending reservation keyed by a unique checkout attempt ID. Abort the transaction if any claim fails. Reusing an attempt ID must return the existing reservation. All checkouts and admin stock adjustments must use the same available-stock invariant.

A worker should find pending reservations by status and expiry time. Cancellation, payment failure and expiry should each conditionally transition a still-pending reservation and restore its units in the same transaction. Final confirmation should conditionally consume a still-valid reservation exactly once. If expiry wins a race with confirmation, reconcile the payment separately. Retry interrupted work using the same attempt ID. Retain terminal records for reconciliation. A TTL index alone cannot release stock.


### Admin overview and activity

The overview counts customer-role accounts by active flag. Product and stock figures exclude archived products; available stock excludes reservations, low stock means 1–4 available units, and out of stock means zero. Pending-payment orders are awaiting_payment; awaiting fulfilment means confirmed or processing. Counts are all-time. Captured totals include only one captured attempt per order with matching order, provider binding, amount and INR currency; ambiguous or unmatched attempts are excluded and counted. Processed refunds are counted separately only when their captured payment, order and binding match and a provider refund ID exists. These are gross recorded captures and refunds, not revenue. Historical cash or payments without matching records are excluded.

Activity combines existing catalogAudit, orderHistory, customerSecurityAudit and normalized Razorpay webhook receipts. Receipt entries show delivery/processing status, not proof of order settlement. Actor and entity filters are exact IDs; date filters are UTC calendar days. Events that were never recorded cannot be reconstructed: catalog edits retain changed field names but not prior values, failed checkout attempts may exist only as webhook receipts or current payment state, and browser-only admin actions have no durable history. Other storefront builder, enquiry, brand and settings demo features still use local storage; their pages remain labeled accordingly.

### Payment consistency stage

The refund worker and cancellation/return paths validate captured-payment relationships before initiating a full refund. The payment worker now performs bounded, leased and backed-off provider-order checks for bindings explicitly scheduled by payment start. See `PAYMENT-HARDENING-DESIGN.md` and `RAZORPAY.md` for migration requirements and critical unresolved payment-launch/expiry limitations. This stage is not production-ready.
