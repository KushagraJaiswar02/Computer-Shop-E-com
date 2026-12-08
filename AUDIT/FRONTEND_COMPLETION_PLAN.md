# Computer Shop frontend completion plan

**Phase 1 · 2026-12-07 · Source audit**

See the [P0 implementation record](#p0-implementation-record), [P1 implementation record](#p1-implementation-record), [P2 implementation record](#p2-implementation-record), and [P3 implementation record](#p3-implementation-record) for follow-up changes and verification. The original findings below describe the audit baseline.

## Scope and evidence

The audit traces the current working tree from [App.tsx](../src/App.tsx) through route components, shared storefront and admin components, API clients, storage, Express mount points and validation. Integration labels describe the observed code. Prior runtime evidence comes from the [final backend report](FINAL_BACKEND_COMPLETION_REPORT.md). This audit did not rerun browser tests, build the app, contact Razorpay or modify a database.

I compared the current code with the [previous API matrix](API_INTEGRATION_MATRIX.md), [feature matrix](FEATURE_COMPLETION_MATRIX.md) and [frontend gaps](FRONTEND_GAPS.md). The current category editor is connected. Its predecessor was local. The current checkout uses durable payment launch operation IDs. Older payment and category descriptions should not drive implementation.

| Classification | Meaning |
|---|---|
| Fully integrated | Current UI reaches the matching server contract for the stated scope |
| Partially integrated | Real API is in use and a material portion of the journey is incomplete |
| UI only / local state | Static or browser-owned behavior, possibly using server product data to display items |
| Disconnected | Feature has no live consumer or its settings do not reach the intended live surface |
| Missing | Current product has no usable feature or screen for the stated capability |
| Blocked by a missing backend capability | The requested server-backed outcome needs a contract or capability absent from the audited code |

## Findings by severity

### High

1. **Payment recovery and cancellation communicate less than the server knows.** Customer and admin cancellation controls use order status alone. After Checkout grants are issued, an awaiting-payment order can reject cancellation until settlement or expiry. The customer detail response's payment summary exposes enabled, status and refund status, without launch ownership, issuance or cancellation eligibility. A different tab generates an operation UUID and receives a conflict. The first tab can replay its original UUID. UI copy should explain this distinction when the server rejects the action. Keep the server authoritative and avoid promising safe retries from another tab. [Customer order screen](../src/features/checkout/Orders.tsx) · [Order transitions](../server/src/orders/service.ts) · [Payment summary](../server/src/payments/records.ts)
2. **Release acceptance still requires the real provider and real store information.** The successful browser tests stub Razorpay. Actual Test Mode webhook delivery, idempotent redelivery and a processed full refund remain external acceptance. Contact is a preview without a recipient, and About and Policies explicitly contain demo disclosures instead of approved retailer details. Customers told to contact support need a real route to support before launch. [Backend handoff](FINAL_BACKEND_COMPLETION_REPORT.md) · [Contact](../src/pages/ContactPage.tsx) · [Policies](../src/pages/PoliciesPage.tsx)
3. **Demo publishing controls imply effects the routed storefront cannot deliver.** The homepage editor saves local config and contains copy promising storefront visibility. Routed desktop and mobile home pages use separate server catalogue rails. The legacy announcement mounts through the unused StoreLayout. In the other direction, the admin shell labels live category writes as browser-only and the footer calls real order history a demo. Fix visibility and wording before expanding any demo capability. [Admin builder](../src/pages/admin/AdminHomepageBuilderPage.tsx) · [Admin shell](../src/pages/admin/AdminLayout.tsx) · [Desktop home](../src/pages/HomePage.tsx) · [Legacy layout](../src/components/layout/StoreLayout.tsx) · [Footer](../src/components/layout/Footer.tsx)
4. **Uncertain storage and transport outcomes need explicit recovery.** Checkout writes a delivery draft and request UUID to session storage before sending the order. It then saves the launch UUID and removes the draft after the response. Any storage exception falls into the same request error handler, including one after a committed order. Verify blocked or full storage, bad saved JSON shape, tab closure, expiry and transport loss. Preserve existing UUIDs and check the saved server order before suggesting another checkout. [Checkout form](../src/features/checkout/Checkout.tsx) · [Razorpay client](../src/features/checkout/razorpay.ts)

### Medium

- Admin orders can read and advance fulfilment and cancel, but do not expose the existing whole sellable return endpoint. Staff currently lack a frontend path to receive a return and see its stock or refund effects. Add the narrow flow only if required for launch. [Admin order dialog](../src/pages/admin/AdminOrdersPage.tsx) · [Returns route](../server/src/orders/routes.ts)
- Payment and refund tables are local ledger views. Exception codes for provider checks can appear as raw identifiers, and the UI has no complete provider history or remediation action. Add readable explanations, links and escalation guidance. Reconciliation and unknown refund outcomes must remain operator follow-up states. [Admin payment UI](../src/pages/admin/AdminPaymentsPage.tsx) · [Read models](../server/src/payments/admin.ts)
- Catalogue discovery uses a shared first page of 24 featured-sorted products for brand options and gaming selections. Taxonomy navigation works. Accurate counts, complete brand facets and series filtering lack a server contract. The legacy path series segment is ignored by BrandPage, while the unavailable-filter notice only checks the query string. [Catalogue provider](../src/context/StoreContext.tsx) · [Brand page](../src/pages/BrandPage.tsx) · [Gaming](../src/pages/GamingPage.tsx)
- The desktop footer filters hardware links on a positive category count. Its directory hook currently builds the tree with an empty product list, making every count zero. Keep taxonomy links visible independently of unavailable counts. [Directory hook](../src/features/catalog/useCategoryDirectory.ts) · [Count calculation](../src/data/categories.ts) · [Footer filter](../src/components/layout/Footer.tsx)
- The shared catalogue gate can hide route-specific listing or search results if its unrelated featured request fails. Saved-product hydration silently falls back to an empty collection on error, and views can show empty before retrieval resolves. Distinguish missing item, stale result, empty selection and request failure. [Responsive gate](../src/components/layout/ResponsiveStoreLayout.tsx) · [Saved-product hydration](../src/context/StoreContext.tsx)
- Shared order and admin reads clear data on refresh. Five-second order polling can replace the detail with loading text and remove focused controls. A refresh failure stops automatic polling until data is recovered. Distinguish first load, background refresh, stale data and a terminal error. [Read hook and polling](../src/features/checkout/Orders.tsx)
- Mobile auth relies on placeholder-only input names and differs from desktop registration's confirmation and inline field feedback. Mobile filter sheets declare dialog semantics but lack the focus and Escape handling seen in AdminModal. These are source findings requiring keyboard and screen reader verification. [Mobile pages](../src/mobile/MobilePages.tsx) · [Desktop auth](../src/features/account/AuthScreen.tsx) · [Admin modal](../src/pages/admin/AdminUi.tsx)

### Low

- Retire unreachable demo checkout, confirmation, legacy storefront layout, old homepage components and archive helpers after checking inbound imports and demo scripts. Keep reachable account demo storage separate from auth and real orders.
- Standardize payment timestamps, missing values, feedback and page labels. Published, draft and archived need consistent copy. Validate mobile safe areas, long records and interaction states before spending time on visual polish.

## 1. Route and page inventory

Public routes are wrapped by ResponsiveStoreLayout. Shell and paired page rendering switch at 767 px. Checkout, confirmation, gaming and informational routes render shared pages inside the selected shell. The account and admin guards check the live session independently of server authorization.

| Path | Mounted component and behavior |
|---|---|
| / | HomePage / mobile Home. Static entry content and live catalogue rails |
| /gaming | Shared GamingPage. Bounded discovery from the featured catalogue sample |
| /shop | ShopPage / mobile Listing. Server listing and URL filters |
| /categories | ShopPage desktop / mobile category index. Same URL has different presentation |
| /category/:categoryId | CategoryPage / mobile Categories. Category and child navigation |
| /category/:categoryId/:subcategoryId | CategoryPage / mobile Listing with nested filters |
| /brand/:brandId | BrandPage on both layouts, mobile wrapper delegates to it |
| /brand/:brandId/:seriesId | Same page and brand query. The series segment does not filter |
| /brands | BrandsPage on both layouts. Sample directory |
| /brands/:brandSlug | BrandPage alias with slug param |
| /product/:slug? | ProductDetailPage / mobile ProductPage. Missing and unavailable product fallback |
| /wishlist | WishlistPage / mobile wishlist. Local IDs and server product hydration |
| /compare | ComparePage / mobile comparison table. Local IDs and server product hydration |
| /cart | CartPage / mobile Cart. Authenticated server cart, with desktop CartDrawer elsewhere |
| /search | Desktop ShopPage / mobile SearchPage. Mobile suggestions link through to listing |
| /enquiry | EnquiryPage. Browser mock submission. request=product selects availability |
| /about | AboutPage. Static demo disclosure |
| /contact | ContactPage. In-memory preview form |
| /policies | PoliciesPage. Demo disclosures and contact link |
| /login, /register | LoginPage/RegisterPage via AuthScreen, or mobile Auth |
| /auth/login, /auth/register | LegacyAuthRedirect preserving query string |
| /checkout | Protected CheckoutPage from features/checkout, shared across sizes |
| /order-confirmation/:orderId | Protected AccountOrderDetail. Confirmation depends on real order state |
| /account | Protected AccountPage with AccountDashboard desktop, mobile account menu |
| /account/details | AccountDetails, also selected by the mobile account subpage wrapper |
| /account/profile | Redirect to /account/details in the nested tree. Mobile uses pathname dispatch and does not render the same nested outlet |
| /account/orders | AccountOrders with pagination |
| /account/orders/:id | AccountOrderDetail. Status, items, delivery snapshot, payment and refund |
| /account/requests | AccountRequests, mock data |
| /account/addresses | AccountAddresses when SHOW_ADDRESSES is true, as currently configured |
| /account/* | Nested desktop NotFoundPage. Mobile GenericAccount fallback can render order list for unmatched subpaths |
| * | Storefront NotFoundPage. No dedicated nested admin wildcard |

| Admin path, under /admin | Mounted component and behavior |
|---|---|
| /admin | AdminDashboardOverview. Server counts and recent activity |
| /admin/homepage-builder | AdminHomepageBuilderPage. Local sections and preview |
| /admin/banners | Same builder, banner view |
| /admin/featured | Same builder, featured view |
| /admin/deals | Same builder, deal view |
| /admin/announcement | Same builder, announcement view |
| /admin/products | AdminProductsPage. List, detail read for editor, publish and archive |
| /admin/inventory | AdminInventoryPage. Server inventory list |
| /admin/inventory/:id | AdminInventoryDetailPage. Stock and movement history |
| /admin/categories | CategoryManager in AdminCategoriesBrandsPage. Root and child management |
| /admin/brands | Same parent component, local brand and series directory |
| /admin/orders | AdminOrdersPage. URL-linked detail modal and transition history |
| /admin/customers | AdminCustomersPage. URL-linked detail, activity and security audit |
| /admin/payments | AdminPaymentsPage. List and detail modal |
| /admin/refunds | AdminRefundsPage. Read-only refund list |
| /admin/payment-exceptions | AdminPaymentExceptionsPage. Read-only exception list |
| /admin/enquiries | AdminEnquiriesPage. Browser demo data and status edits |
| /admin/settings | AdminSettingsPage. Browser demo reset controls |
| /admin/history | AdminHistoryPage. Server activity |
| /admin/archive | AdminArchivePage. Archived catalogue and restore to draft |

Evidence: [Route declarations](../src/App.tsx) · [Store shell](../src/components/layout/ResponsiveStoreLayout.tsx) · [Mobile dispatch](../src/mobile/MobilePages.tsx) · [Account guard](../src/features/account/ProtectedAccountRoute.tsx) · [Admin guard](../src/pages/admin/AdminGuard.tsx)

## 2. Customer feature matrix

| Feature | Classification | Current behavior and follow-up |
|---|---|---|
| Registration, sign-in, sign-out and session restore | Fully integrated | Cookie session, CSRF bootstrap, clear failure states and guarded returnTo. Test mobile labels and parity |
| Account name and password | Fully integrated | Name updates on server, email read-only, password change requires fresh sign-in |
| Email change, password reset or verification UX | Missing | No corresponding customer workflow or route was found. Confirm product requirement first |
| Home and gaming discovery | Partially integrated | Live rails or bounded feed. Managed promotions absent |
| Category tree and product pages | Fully integrated | Server taxonomy/listing and products by slug, with gallery, specifications and fallback images. Related discovery is a sampled recommendation |
| Search, filters and pagination | Partially integrated | Server product search, price, availability and deal filters. Full brand options and counts unavailable. Mobile search and listing differ |
| Brand directory and brand results | Partially integrated | Brand result query is live, directory options sampled. Legacy series route drops the series choice |
| Complete brand facets, series and reliable category counts | Blocked by a missing backend capability | No complete facet/count or series query contract |
| Wishlist and compare | UI only / local state | Browser product IDs with current product hydration. No server identity or syncing |
| Cart | Fully integrated | Signed-in cart, expected revision, mutation lock, refresh and same-browser notifications. Guest action redirects to login |
| Guest cart and guest checkout | Blocked by a missing backend capability | Current cart and checkout require a session |
| Quote, address and order placement | Fully integrated | Server quote fingerprint and server totals, checkout request UUID and validated address. Delivery input is an order snapshot |
| Razorpay initiation and verification | Partially integrated | Test Mode, provider grant, signature callback, reconciliation and real order refresh. Retry, storage, explicit failure and 409/503 UX still need acceptance |
| Order history, detail and timeline | Fully integrated | Paginated owner-scoped data, item and address snapshots. Timeline uses real order timestamps |
| Cancellation and refund visibility | Partially integrated | Cancel endpoint and server refund summary. Explain pending launch conflicts and refund states |
| Saved addresses | UI only / local state | Read-only legacy browser records. Saved-address writes and defaults have no API |
| Saved payment references | Blocked by a missing backend capability | Hidden mock card reference UI. Provider-supported token or reference flow absent |
| Shipment tracking | Blocked by a missing backend capability | Order states are available. No carrier or shipment event contract |
| Product reviews | Disconnected | Legacy demo ReviewsSection has no routed consumer and no reviews service |
| Product request, enquiry and contact | UI only / local state | Demo requests are browser records. Contact only changes component state |
| Retailer shipping, returns, privacy, warranties and support information | Missing | Routed disclosure pages exist. Approved live content and support channel are an external dependency |

## 3. Admin feature matrix

| Feature | Classification | Current behavior and follow-up |
|---|---|---|
| Role-gated admin shell | Fully integrated | Server-issued role and server role checks. Mobile drawer and idle warning. Verify warning, renewal and re-entry interactions |
| Overview and activity | Fully integrated | Live aggregates and filterable history. Recorded history only |
| Product and publication workflow | Fully integrated | List, create, edit with expectedUpdatedAt, publish/unpublish and archive. Create, stock and publish are separate writes. Verify lost response and partial setup recovery |
| Stock adjustment and movements | Fully integrated | Adjustment UUID, reason, available and reserved totals, history. Verify conflict retry and pagination |
| Category management | Fully integrated | Public tree reads and role-gated writes. Root/child create, name and description edit, deletion reference checks. Shell copy is stale |
| Brand and series management | UI only / local state | Read-only admin base-store directory. No brand write API or live directory |
| Fulfilment, cancellation and history | Fully integrated | Existing actions, status gates, cancellation reason and paginated history. Payment-launch conflict UX is partial |
| Receive sellable whole return | Missing | Existing backend POST has no frontend action. Implement if staff need it during launch |
| Customer records and history | Fully integrated | Admin-scoped detail, payment summary, activity and audit, with pagination |
| Suspend/reactivate customer | Partially integrated | API and UI work in supported environments. Production action is intentionally disabled |
| Payments, refunds and exceptions | Fully integrated | Read-only server ledger for current scope. Direct refund submission, manual resolution and external refund history are separate capabilities |
| Refund and payment recovery operations | Blocked by a missing backend capability | No standalone manual resolution or partial-refund endpoint. Full automatic refund after eligible cancellation/return already exists |
| Archive and restore | Fully integrated | Server archived products, restore to unpublished draft, reference validation |
| Global search | Partially integrated | Order-only search sends q to the orders page. No cross-entity backend search |
| Homepage builder, banners, featured, deals and announcements | Disconnected | Browser editor/preview. Routed store never publishes from its config |
| Enquiries | UI only / local state | Local queue and status updates |
| Settings | UI only / local state | Demo reset and browser preferences. No live merchant settings writes |

## 4. API integration matrix

All app fetches found use services/api.ts. The mapping includes composed paths and suffixes discovered in the consuming components. The separate Razorpay script is loaded by script tag. Product images, configured external links and browser navigation are outside the shop API matrix.

| Method and current path | Frontend caller | Server contract and observations |
|---|---|---|
| POST /api/auth/csrf | services/api.ts | auth/routes bootstrap header and origin, in-memory token cache |
| POST /api/auth/register | services/account/auth.ts via desktop/mobile auth | auth/routes strict name, email, password |
| POST /api/auth/login | services/account/auth.ts | auth/routes session regeneration and CSRF token rotation |
| GET /api/auth/me | services/account/auth.ts, useAuth restore/recheck | auth/routes authenticated public user |
| POST /api/auth/logout | services/account/auth.ts | auth/routes CSRF and cookie/session cleanup |
| PATCH /api/auth/change-password | AccountDetails via account auth | auth/routes validates current/new password, revokes sessions |
| PATCH /api/auth/profile | useAuth / AccountDetails | auth/routes accepts name, refreshes current user |
| GET /api/products | services/catalog.ts via header, home, directory, pages and filters | catalog/routes parses q, category, subcategory, brands, price, availability/deals, sort and bounded pages. Client maps price/rating sort aliases, no series query |
| GET /api/products/:slug | services/catalog.ts via product / saved IDs | catalog/routes public availability, 404 maps to missing or unavailable |
| GET /api/categories | services/catalog.ts, AdminProducts, AdminInventory, CategoryManager | catalog/routes returns public root/child tree. No counts |
| GET /api/cart | services/cart.ts / useCart | cart/routes owner snapshot and revision |
| POST /api/cart/items | services/cart.ts / useCart | productId, quantity, expectedRevision |
| PATCH /api/cart/items/:productId | services/cart.ts / useCart | quantity and expectedRevision |
| DELETE /api/cart/items/:productId | services/cart.ts / useCart | expectedRevision; removes owned line |
| DELETE /api/cart | services/cart.ts / useCart | expectedRevision; clears owned cart |
| GET /api/checkout/preview | Checkout | orders/routes owner quote with paymentEnabled and issues |
| POST /api/checkout | Checkout | current online-only body, checkoutRequestId, quoteFingerprint, validated shippingAddress. Order can commit with payment=null |
| GET /api/orders | AccountDashboard and AccountOrders | owner, page and limit |
| GET /api/orders/:id | AccountOrderDetail and confirmation | owner, order and payment summary |
| POST /api/orders/:id/payment | AccountOrderDetail | configured provider only, UUID operationId, shop order owner and active reservation |
| POST /api/orders/:id/payment/verify | checkout/razorpay.ts | configured provider only, order/payment identifiers and signature. Confirmation uses fetched server state |
| POST /api/orders/:id/cancel | AccountOrderDetail | owner, empty payload. Launch in progress and invalid lifecycle states can conflict |
| GET /api/admin/overview | AdminDashboardOverview | admin/overview aggregations |
| GET /api/admin/activity | AdminHistoryPage | admin/overview activity filters, UTC dates and pages |
| GET /api/admin/products | AdminProducts, AdminInventory, AdminArchive | catalog/routes admin list, publication, stock, sort and pagination |
| GET /api/admin/products/:slug | AdminProducts editor, inventory detail | admin catalogue product including stock and draft fields |
| POST /api/admin/products | AdminProducts | validated catalogue draft and stable slug in request |
| PATCH /api/admin/products/:slug | AdminProducts | changed fields and optional expectedUpdatedAt, sent by editor |
| PATCH /api/admin/products/:slug/publication | AdminProducts | published boolean and catalogue validation |
| DELETE /api/admin/products/:slug | AdminProducts | archive action |
| POST /api/admin/products/:slug/restore | AdminArchive | restores to draft, validates taxonomy |
| POST /api/admin/products/:slug/stock | AdminProducts initial stock, AdminInventory | adjustmentId, integer delta, reason. Server idempotency |
| GET /api/admin/products/:slug/stock/history | AdminInventory detail | paginated movements |
| POST /api/admin/categories | CategoryManager | slug, name, description and optional root parent |
| PATCH /api/admin/categories/:slug | CategoryManager | name and description. Server supports additional metadata, with no parent/slug relocation |
| DELETE /api/admin/categories/:slug | CategoryManager | refuses products and child references |
| GET /api/admin/orders | AdminOrders, AdminLayout links to filtered orders page | admin search/status/payment/date/sort/paging |
| GET /api/admin/orders/:id | Admin order dialog | server detail, payment summary when configured |
| GET /api/admin/orders/:id/history | Admin order dialog | transition history page |
| PATCH /api/admin/orders/:id/status | Admin order dialog | processing, shipped or delivered with server transition validation |
| POST /api/admin/orders/:id/cancel | Admin order dialog | reason, transactional stock and qualifying full-refund queue |
| GET /api/admin/customers | AdminCustomers | server filters and page |
| GET /api/admin/customers/:id | Admin customer dialog | detail with securityActionsEnabled |
| GET /api/admin/customers/:id/activity | Admin customer dialog | paged financial/order summary data |
| GET /api/admin/customers/:id/audit | Admin customer dialog | paged account audit |
| POST /api/admin/customer-security/:id/:action | Admin customer dialog | suspend/reactivate reason, existing environment gate |
| GET /api/admin/payments | AdminPayments | filters, order and provider references, pages |
| GET /api/admin/payments/:orderId | Payment modal | binding, attempts, related refund and bounded event data |
| GET /api/admin/refunds | AdminRefunds | read-only filters and paging |
| GET /api/admin/payment-exceptions | AdminPaymentExceptions | paginated exceptions, no resolution write |

Verified server-only paths with no matching frontend call: GET /api/categories/:slug, POST /api/admin/orders/:id/returns, GET /health and /api/health, and POST /api/webhooks/razorpay. The webhook is for Razorpay and its absence from the frontend is expected. The returns endpoint accepts a defined reason and receivedInSellableCondition=true. No unknown shop API method/path was found among active calls. This is a static mapping, so response values, permission failures and filter combinations still need runtime acceptance.

API boundaries: same-origin credentials and no-store reads, in-memory CSRF with generation invalidation, 401 and recognized CSRF errors trigger session recheck. There is no automatic unsafe write replay. Backend mount paths own role, session, CSRF and order-owner checks. Most administrative and order response types use TypeScript assertions, while the catalogue mapper validates basic fields at runtime. Treat schema/enum drift as an explicit test case. [Client](../src/services/api.ts) · [Mounts](../server/src/app.ts) · [Auth](../server/src/auth/routes.ts) · [Catalogue](../server/src/catalog/routes.ts) · [Cart](../server/src/cart/routes.ts) · [Orders](../server/src/orders/routes.ts) · [Payment reads](../server/src/payments/adminRoutes.ts) · [Customer reads](../server/src/auth/adminCustomerRoutes.ts)

## 5. Browser storage, demo and dead code

| Source | Scope | Next action |
|---|---|---|
| StoreContext wishlist and compare IDs | Browser-local preference and comparison. Live product display for resolved IDs | Keep local with clear wording. Verify deleted/out-of-stock IDs and failed hydration |
| StoreContext legacy catalogue, archive, orders, enquiries and home config | Browser fixtures. Routed product/inventory/archive/order reads use server. Demo enquiries and builder still use browser data | Isolate from live navigation. Check test fixture dependencies before removal |
| compshop_mock_accounts_v1 | Legacy/demo records through account mock storage, including address/card references, requests and saved products. Real authentication uses server | Keep enabled demo/address notices explicit. Verify browser-profile switching and stale records. Keep card UI disabled |
| Session storage compshop.checkout.<owner> | Resend-safe UUID, address and quote draft, retained until handled. Same-tab only | Validate saved shape, handle storage failure and review cleanup on logout or expiry |
| Session storage compshop.payment.<order> | Same-tab launch operation ID. Public provider parameters returned only by backend | Explain tab ownership. Never generate a replacement to bypass a conflict |
| Mock admin audit and settings flags | Browser demo audit/reset, including wishlist and comparison | Maintain explicit deletion scope. Preserve live server records |
| Theme and admin sidebar | Browser presentation preferences | Keep local. Guard storage access where it can throw |
| Contact form preview | Only React state | Replace with approved support path when supplied |
| Unrouted old code | src/pages/CheckoutPage.tsx, OrderConfirmationPage.tsx, legacy StoreLayout/AnnouncementBar chain, old home sections, ReviewsSection, archiveActions; unused mobile admin dispatch branch | Verify importer reachability before removal. Route aliases are compatibility behavior, not dead code |

## 6. Forms, interaction states and responsive issues

| Area | Existing states or validation | Gaps and acceptance checks |
|---|---|---|
| Customer auth and profile | Email normalization and local validation, desktop inline field errors, password rules, server validation and re-login; profile success and retry | Mobile input labels/autocomplete/confirmation consistency, validation after autofill, session expiry while editing |
| Cart and checkout | Load, empty, missing item, price change, shortage, revision conflict, quote reload, and resend handling; input bounds on name/address/phone and backend Zod | Pending storage failures, input focus/field error announcement, keep order identity on recoverable 409/503. Test tablet viewport and refresh mid-mutation |
| Orders | Loading, retry, empty history, pending/processing/confirmed/expired/cancelled, refund and reconciliation labels | Keep current details while polling, make refund/status accessible, distinguish failed/expired/unknown provider state, explain still-processing cancellation and lost grant |
| Discovery and saved items | Catalogue status and retry, list pagination and empty results, missing image fallbacks | Remove gate coupling where possible. Show saved-item hydration status, samples and true emptiness. Validate invalid filter/page URL and desktop/mobile query parity |
| Admin product, stock and categories | Native fields plus domain parsing, edit concurrency, adjustment ID, forms, success/error messages, confirmation for destructive actions | Preserve context after a committed create with failed stock/publish. Distinguish first-load error from empty list. Verify smallest viewport, button labels and required fields |
| Admin list/detail and payments | Filters, pages, server errors and empty states on major screens, modal focus trap and escape | Validate navigation/focus after mutation, filters after refresh and back, tall modal scrolling, long identifiers, status labels and restricted actions |
| Responsive navigation and controls | Store mobile breakpoint 767, dedicated mobile drawer/filters/cart. Admin drawer has focus handling and mobile table styles | Verify 320, 375/390, 430 and 768 widths, keyboard/focus/blur, stacked dialogs, safe-area padding, scrolling and long strings. Mobile /account/profile and unknown routes need parity with desktop |
| Demo forms and content | Local enquiry confirmation explicitly says it was not sent, Contact preview has disclaimer | Move disclosure before any PII collection, or hide demo forms outside demo. Ensure operator preview never says published |

## 7. Test inventory and uncovered journeys

Fifteen browser test files were located under scripts. Their asserted behavior matters more than the file names. The prior completion report recorded 92 backend cases passed with zero skips, and browser coverage of 28 cases across a sequential 27/28 run and a successful targeted rerun after fixing the stale admin mobile assertion. The audit inspected the suites. Those results belong to the prior run, not a fresh run against this checkout.

| Browser suite(s), test-<name>-browser.mjs | Observed coverage | Still to verify |
|---|---|---|
| auth | 11 nested scenarios, protected/legacy routes, registration, credentials, return-to and refresh, CSRF, expiry, admin isolation and mobile logout | Mobile field parity, admin idle warning/expiry and focus, session loss during destructive action |
| catalog, storefront-completion, gaming | Server listings, search/filters and selected responsive discovery, product rendering, sample directory and image fallback scenarios | Failed shared feed vs valid route query, broad page/deep-link matrix, unavailable images and stale saved IDs in all layouts |
| cart | Persistent cart and desktop/mobile operations | Full second-tab behavior under revision conflicts, blocked storage/offline, keyboard and screen reader coverage |
| checkout, purchase-journey | No-provider checkout, retries after dropped response, quote conflicts, duplicate clicks, mobile/tablet, synthetic Razorpay dismissal/failure/lost callback, and competing session rejection | Real provider checkout, webhook replay and refund, post-issuance cancellation UX, bad storage, pending refresh and late-capture handoff |
| customer-profile | Live profile and order history across reload | Password-change UI and reauthentication, empty/loading/error order detail and all aliases mobile, refund timeline |
| admin-products, admin-categories, admin-inventory | Product creation/edit/publication and mobile menu, category CRUD/refresh and referenced deletion, stock/history and storefront reflection | Product multi-step partial save, mobile modal keyboard/focus, archived category references and parameter drift |
| admin-orders | Staff state transition workflow | Return receipt if surfaced, post-launch cancellation/result conflict, full-refund follow-through with staging |
| admin-payments | Persisted payment/refund/exceptions reads | Interpretation of unresolved/mismatch/worker exhaustion, live external ledger checks |
| admin-customers | Customer admin controls and audit in development | Production-disabled action UI, broad filters and customer detail authorization transition |
| admin-overview | Mobile navigation and overview/history/archive pages | Live data audit and failure states on narrow/slow devices |

Backend suites for auth, cart, catalogue, profile, orders, payments/refunds, overview and customer security supply additional contract/concurrency evidence. Separate demo/contrast scripts are static or fixture checks rather than transaction/browser coverage. Current source has no comprehensive component unit, accessibility, screenshot regression or multi-browser suite observed. The current Chromium harness uses a disposable Mongo replica set, Chromium and Vite. Previous parallel cold starts timed out, so start acceptance sequentially. Use clean fixture data and a temporary build output, and keep actual provider testing separate from synthetic checkout.

## 8. Recommended implementation sequence

| Priority and phase | Scope | Exit check |
|---|---|---|
| P0 · Payment and launch truthfulness | Make payment, cancellation and recovery copy match the backend. Keep order identity on uncertain submission and use the original tab's operation. Use conflict messaging where eligibility is unavailable. Make support/policy gates explicit. Label or hide demo publishing and remove stale order/category labels | Confirm no duplicate checkout launch, accurate progress/expiry/late capture and cancellation behavior, and a safe fallback when tab storage or provider callback fails |
| P1 · Complete existing live operator and customer flows | Fix order polling, typed response/status handling where necessary, readable reconciliation guidance, product partial-save recovery, error/empty distinctions, role-disabled control copy. Add the existing sellable return flow only if business approved | Verify real state before and after refresh. Resolve all high findings feasible with current API. Each workflow documents loading, empty, error, retry and success |
| P2 · Responsive parity and accessibility | Close mobile account alias/404 gaps, improve mobile auth and sheet focus/keyboard support, validate narrow admin layouts, forms, breakpoints and money/status labels. Decouple shared catalogue failure from independent routes where practical | Desktop, tablet and phone acceptance for login, browse, checkout, account and staff actions, including keyboard-only and focus restoration |
| P3 · Release validation and cleanup | Exercise real Razorpay Test Mode through signed webhook and full refund. Run browser and contract suites sequentially on clean fixtures. Remove verified unreachable demo modules and only then polish styles and bundle size | Passing evidence per journey and an owner for open provider exceptions. No demo published claims on launch routes |

## 9. Dependencies, risks and explicit deferrals

- **Backend contract freeze.** Use existing routes. Customer cancellation eligibility and launch state are not currently exposed directly. Better UI can interpret a server conflict now. A new eligibility field would be a later, separately agreed backend change. Likewise, existing status/history and refund reads support explanation, while making an operator action available requires a backend contract.
- **External dependencies before public launch.** Test Mode merchant credentials, a reachable webhook, verified real refund and replay, approved support contact and policies, staged legacy binding reconciliation, and a named operations owner. Production customer security controls and first admin provisioning remain separate from this frontend plan.
- **Defer pending backend support.** Server-saved addresses and defaults, synchronized wishlists, guest orders/cart, payment reference saving, shipment tracking, reviews, real request/contact delivery, support queue, CMS/announcements/promotions, managed brands and series, full facets/counts, merchant settings, manual or partial refunds, and cross-entity admin search. For launch, hide or explicitly label their demo surfaces. Keep current browser comparison/preferences if desired.
- **Scope decisions.** Existing whole-order returns can be surfaced without a new endpoint if operationally needed. Account email change, reset/verification and delivery notifications require product and backend decisions. Preserve prepared local changes, generated artifacts and documentation history throughout execution.

## 10. Repository provenance

- Branch codex/backend-foundation-auth at aba5400. Initial status had 20 modified files and four untracked files from earlier work. No staged changes were reported.
- Initial modified paths comprised package.json, pnpm-lock.yaml, browser harness and product/checkout scripts, the two payment guides, backend order/payment changes and payment tests, App.tsx, three checkout modules, and the admin category/settings pages.
- Initial untracked files were FINAL_BACKEND_COMPLETION_REPORT.md and PAYMENT_TRANSITIONS.md under AUDIT, root README.md, and scripts/test-admin-categories-browser.mjs.
- Final status remained on the same branch and commit with 20 modified files and five untracked files. The sole added path was this report. Scoped status found no changes to dist or tsconfig.tsbuildinfo. Git diff --check passed with line-ending notices on pre-existing edits.

## P0 implementation record

**2026-12-08 · Checkout, payment recovery and disclosure**

- Checkout validates old drafts before using them. Unreadable drafts require explicit acknowledgement and provide an order-history link. A blocked or full session store prevents a fresh order request, and a cleanup failure after a committed response leaves the authoritative order accessible with a storage-specific warning.
- Uncertain checkout responses keep the exact request ID, quote and address. Customers can check server order history or explicitly resend the saved request in the original tab. The server's idempotent replay can find an existing order, including an expired order, without relying on the current cart. An exact quote/cart rejection releases the draft and reloads the quote. Recovering an order does not open a checkout window automatically.
- Order detail rechecks the server after launch, dismissal, verification and cancellation. It preserves the originating payment operation ID, explains concurrent launch conflicts and outstanding-launch cancellation rejection, and distinguishes unresolved, awaiting, processing, failed, expired, captured and refund states. Refresh keeps the same order visible and labels a failed refresh as stale. Staff order detail uses the same cancellation conflict guidance.
- The contact page has no personal-information form without a configured recipient. Policy and support wording describes current test availability. The enquiry form continues to disclose browser-only processing before input. The footer retains taxonomy links with zero or unavailable counts and calls real order history by its name. Category admin identifies catalogue persistence. Homepage admin uses local preview language.

### Files and coverage

- Checkout, status and API: `src/features/checkout/{Checkout,Orders}.tsx`, `src/features/checkout/razorpay.ts`, `src/services/api.ts`.
- Staff and storefront: `src/pages/admin/{AdminOrdersPage,AdminHomepageBuilderPage,AdminLayout}.tsx`, `src/pages/{ContactPage,PoliciesPage}.tsx`, `src/components/layout/Footer.tsx`.
- Updated `scripts/test-checkout-browser.mjs` for competing sessions, 409/503 handling, active and eligible cancellation, lost responses, blocked storage, malformed drafts and failure to clear a committed draft. Extended `scripts/test-admin-categories-browser.mjs` for persistence copy, local announcements, contact and enquiry disclosure, order history and category links.

### Remaining limits and merchant input

- When the tab and its session storage are gone, the current contract cannot look up an order by the lost browser request ID or transfer its payment launch. Customers can review the server order in authenticated order history. Reopening an existing payment launch requires its original operation ID. The UI cannot determine cancellation eligibility in advance from the current response fields.
- Status and recovery use the existing server contracts. Real Razorpay Test Mode webhook delivery, replay and processed refund verification remain external. The local browser tests use a synthetic provider.
- The retailer must supply an approved support channel, registered business information, and shipping, return, refund, warranty and privacy terms before public launch. Homepage publishing and other P1 work are deferred.

### Verification results

- The sequential Chromium run of `node --test --test-concurrency=1 --test-reporter=tap scripts/test-admin-categories-browser.mjs scripts/test-checkout-browser.mjs scripts/test-purchase-journey-browser.mjs` produced **4 passed, 1 failed, 0 skipped**. Both checkout and both purchase journeys passed. The category suite found one remaining “Live preview” announcement heading, which was corrected.
- The sequential rerun `node --test --test-concurrency=1 --test-reporter=tap scripts/test-admin-categories-browser.mjs scripts/test-admin-orders-browser.mjs` produced **2 passed, 0 failed, 0 skipped**. All six distinct cases passed across these runs. The harness used local Chromium and a disposable MongoDB replica set on port 27972. Payment outcomes used the existing simulated provider boundary.
- `pnpm exec tsc --noEmit --incremental false -p tsconfig.json` passed. `pnpm exec vite build --outDir <temporary-directory>` passed with the existing chunk-size warning. `git diff --check` passed with Windows line-ending notices. Generated outputs were preserved.
- Branch `codex/backend-foundation-auth` and HEAD `aba5400` stayed in place. Initial status had 20 modified and five untracked files. Final status has 27 modified and the same five untracked files, including the updated audit and the pre-existing category browser test. No staged paths, backend edits, commits, pushes or deployments were made during P0.

## P1 implementation record

**2026-12-08 · Order refresh, payment explanations and staff product setup**

- The order reader keeps the last authorized server response visible during refresh and transient failures. Permission, session and missing-record responses clear the view. Customer detail polls only pending orders or queued/processing refunds. Polling slows after errors or extended waits, pauses in hidden tabs, and cleans up the browser timer and fetch on navigation. Refresh keeps its control mounted and focused.
- Customer and staff views distinguish authorization from capture and queued or processing refunds from a server-confirmed refund. Admin exceptions explain known checks and display unfamiliar identifiers as technical details. The dedicated exceptions API omits the retry schedule and count, so that view gives conditional guidance. Admin order detail can use the existing binding fields to distinguish retry scheduled from checks exhausted. A lookup failure does not by itself confirm a failed refund.
- The product editor retains a stable slug, the requested steps and the original stock adjustment UUID while setup is open. It reads the current product before a continuation, reuses the stock UUID if the outcome was uncertain, and skips work already confirmed. Lost stock responses and rejected publication leave the original draft and next action visible. Edit requests retain the optimistic update timestamp.

### Files and coverage

- `src/features/checkout/Orders.tsx` and `paymentLabels.ts` implement the read state lifecycle and payment/refund labels.
- `src/pages/admin/AdminOrdersPage.tsx`, `AdminPaymentsPage.tsx` and `AdminProductsPage.tsx` provide the staff status and recovery flows.
- `scripts/test-customer-profile-browser.mjs`, `test-admin-payments-browser.mjs` and `test-admin-products-browser.mjs` cover polling, focus, transient errors, terminal state, authorization, refund and exception labels, and staged product recovery.

### Limits and decisions still required

- The existing sellable whole-order return contract accepts `refused_delivery` or `customer_return` with `receivedInSellableCondition: true` for shipped or delivered orders. Staff workflow approval is still required to expose it. Confirm who verifies the full return and sellable condition, and who owns refund follow-up. P1 leaves the frontend action and its browser tests deferred.
- In-progress product setup is retained in the editor. Closing or reloading it loses that browser context. Staff should find the existing slug and verify its current stock and movement history before making a separate adjustment. The product and audit rows are durable.
- Displayed refund state describes what the server recorded. Real Razorpay staging delivery, repeat delivery and refund verification remain open. P2 was not started.

### Verification results

- Ran browser suites sequentially with Chromium and disposable MongoDB replica set port 27973. In the isolated workspace, `node --test --test-concurrency=1 --test-reporter=tap scripts/test-admin-products-browser.mjs scripts/test-admin-payments-browser.mjs scripts/test-admin-orders-browser.mjs scripts/test-customer-profile-browser.mjs scripts/test-checkout-browser.mjs scripts/test-purchase-journey-browser.mjs` returned **8 passed, 1 failed, 0 skipped**. The polling fixture intercepted a Strict Mode mount request before the first successful read.
- After moving the interception to the first background refresh, `node --test --test-concurrency=1 --test-reporter=tap scripts/test-admin-products-browser.mjs scripts/test-customer-profile-browser.mjs` returned **3 passed, 0 failed, 0 skipped**. Across the runs all nine distinct cases passed. The polling test covers preserved detail and focus, a 503 with stale data, recovery, terminal stop, authorization versus capture, and clearing data on permission loss. Product recovery covers a lost response after committing stock, replay of the same stock UUID, and a rejected publication followed by explicit continuation. Payment cases exercise local records and a synthetic provider, not a real merchant.
- `pnpm exec tsc --noEmit --incremental false -p tsconfig.json`, `pnpm exec vite build --outDir <temporary-directory>`, and `git diff --check` all passed. Vite reported a 625 kB main chunk warning. Git reported Windows line-ending notices.
- Initial status on branch `codex/backend-foundation-auth` at `aba5400` was 27 modified and five untracked files. Final status is 31 modified and six untracked files. The only new path is `src/features/checkout/paymentLabels.ts`. No staged paths, backend source edits, tracked build outputs, commits, pushes or deployments were added in P1.

## P2 implementation record

**2026-12-08 · Responsive parity and accessibility**

- Mobile and desktop use the same authentication form and validation. Persistent field labels, input types and autocomplete cover sign-in and registration. Submission validates the current form values, including autofilled DOM values, associates errors with inputs, and focuses the first invalid field.
- Mobile account subpages now use the same nested router outlet as desktop while retaining the mobile account landing navigation. The profile alias redirects to details. Unknown subpaths show a dedicated account not-found message with a return link.
- Mobile filter, sort, search and image sheets share focus isolation with admin dialogs and the admin drawer. Background content is inert, focus stays inside, Escape closes the dialog and focus returns to the opener when available. The sheet scrolls internally, while applying filters updates the query without adding synthetic hash entries. Browser Back follows normal route history.
- Admin compact navigation extends through tablet widths. Narrow tables keep their fields and actions, long references wrap, and admin dialogs support internal scrolling within the viewport. Shared admin fields separately identify their label, help and error text.
- Admin query changes keep the current page mounted so staff can close order, customer and payment dialogs without losing the triggering row or scroll position. The Orders page updates its filters when navigation supplies a search or status in the URL. Protected pathname changes, session-expiry responses and visibility rechecks still validate the session. The server continues to authorize each request.
- The shop, search and individual brand pages can load their own product data independently of the shared featured catalogue request. They still use the existing server endpoints and validation.

### Files and coverage

- Auth and routing use `src/features/account/{AuthScreen.tsx,useAuth.tsx}`, `src/App.tsx`, `src/pages/{AccountPage.tsx,NotFoundPage.tsx}`, and `src/mobile/MobilePages.tsx`.
- Dialog and responsive behavior use `src/hooks/useModalFocus.ts`, `src/components/layout/{ResponsiveStoreLayout.tsx,mobile-store.css}`, and `src/pages/admin/{AdminLayout.tsx,AdminOrdersPage.tsx,AdminUi.tsx,admin.css}`.
- Focused responsive, keyboard, and layout checks live in `scripts/test-responsive-accessibility-browser.mjs`.
- This implementation record is in `AUDIT/FRONTEND_COMPLETION_PLAN.md`.

### Verification environment

- Chromium portrait viewports were 320×640, 375×640, 390×640, 430×640, and 768×850. The desktop viewport was 1280×850.
- The responsive matrix checks storefront navigation through checkout and order detail, account aliases, sign-in and registration labels, autofill-like DOM changes, field-level errors, filter URL and selection state, and staff dialogs. Keyboard checks cover Tab and Shift+Tab, Escape, focus restoration, background isolation, and access to controls inside a scrolling dialog. The payment fixtures exercise long identifiers and the exceptions route exercises unbroken error text.
- Tests run serially against disposable MongoDB on port 27974. `pnpm exec tsc --noEmit --incremental false -p tsconfig.json`, `pnpm exec vite build --outDir <temporary-directory>`, and `git diff --check` passed. Vite reported a 626.77 kB minified main chunk. Git reported Windows line-ending notices.
- Git branch `codex/backend-foundation-auth` stayed at `aba5400`. Initial status was 31 modified and six untracked files. Final status is 40 modified and eight untracked files. All paths present initially remain in the working tree. The index stayed empty and generated files stayed untouched. Existing backend diffs predate P2.

### Browser results

- The first responsive matrix run returned **2 passed, 1 failed, 0 skipped**. The failure reproduced on the 320 px order dialog because query-only navigation caused the admin guard to unmount the page. After addressing that navigation behavior and narrowing an ambiguous payment locator, the responsive matrix returned **3 passed, 0 failed, 0 skipped**.
- The 15 existing browser test files, run with `node --test --test-concurrency=1 --test-reporter=tap`, returned **29 passed, 0 failed, 0 skipped** across 18 top-level cases and 11 authentication subtests. The suites covered admin category, inventory and product mutations, authorization, session expiry, account persistence, cart, checkout and purchase recovery. Payment tests use a simulated gateway.
- The final run of `node --test --test-concurrency=1 --test-reporter=tap scripts/test-responsive-accessibility-browser.mjs` returned **3 passed, 0 failed, 0 skipped** in 167.5 seconds. It also verified that the desktop sidebar remains visible behind a dialog and that the admin order search and direct Add product link work after query-only navigation.

### Remaining limits

- Chromium viewport and keyboard checks do not replace testing with physical mobile keyboards, assistive technology, or additional browser engines. No WCAG compliance claim is made.
- P0/P1 constraints still apply to real Razorpay staging and sellable-return business policy. P3 remains separate.

## P3 implementation record

**2026-12-08 · Frontend release candidate**

### Implementation

- Route-level bundles defer admin pages and styles, gaming, checkout and the desktop product detail page. The route declarations, aliases and authorization guards still apply. Route loading announces progress, and a failed route import offers a reload while the loaded storefront shell stays available.
- Wishlist bulk moves await each server cart mutation. A confirmed move removes only the corresponding saved item. A rejected or uncertain write stops the operation and keeps the remaining selections available for review. The desktop cart drawer opens after all writes succeed.
- Browser wishlist restoration preserves changes made while the session check or saved basket load is pending. It applies only the changes made during that check to the verified customer's saved selection. Switching away from an already known customer still clears the previous customer's basket.
- Both comparison views disclose browser-only persistence. Mobile removal controls identify the selected product. Admin enquiries identify their browser-only source. Both the legacy series path and the series query parameter show the existing explanation that the catalogue can list the brand but cannot filter its series.
- Shop, About, Contact and Policies use the existing shell’s main landmark. Product results keep a named region within it.
- Added browser coverage for saved-item persistence, recovery after a rejected bulk move, and a failed lazy route. Extended the existing admin cases to exercise archive and restore to draft, and cancellation before payment using the real local endpoints.

### Cleanup inventory

- Removed the unrouted checkout and confirmation files `src/pages/{CheckoutPage,OrderConfirmationPage}.tsx`, the legacy `src/components/layout/{StoreLayout,AnnouncementBar}.tsx` chain, and `src/pages/admin/archiveActions.ts`.
- Removed the unused `src/components/home/{BestsellersSection,BrandsSection,DealsSection,FeaturedSection,HeroBanner,NewArrivalsSection,ReviewsSection,TrustSection}.tsx` files and `BrandsSection.css`. Route and import searches found no executable references to these files outside the retired chain. Test and demo scripts were checked for direct imports, dynamic references and globs. Historical documentation and generated build artifacts still reflect their original snapshots. Git showed each removed file as tracked and clean before deletion.
- Retained live `CategorySection`, `TechnicalBackground`, the responsive shells, the checkout feature and compatibility routes. Retained the local wishlist and compare selection, demo enquiries and builder previews, demo reset settings, and fixture generators used by `scripts/check-demo.mjs`. P2 had already retired the unused mobile admin dispatch branch.
- Deferred deeper changes to the shared fixture store. Routed admin previews, browser account requests and demo tooling still use it. Complete brand and series filters, true contact and support, saved addresses, shipping tracking and saved payment methods require capabilities outside this release. Staff handling for sellable returns and late or ambiguous payment outcomes remains an operational decision.

### Bundle measurements

- Vite builds to temporary directories used the same existing dependency tree and minifier. Direct module analysis of the original entry identified React DOM, React Router and Tailwind Merge as the largest dependency contributions. The largest app contribution came from eagerly imported admin pages, followed by the browser demo catalogue. The entry analysis found one resolved runtime package for each of these large dependencies. No dependency change was required.
- Initial desktop JavaScript went from **626.77 kB to 455.43 kB** minified, a reduction of **27.3%**. Gzip went from **177.10 kB to 135.25 kB**. Initial minified CSS went from **112.21 kB to 71.91 kB**. The Vite 500 kB warning cleared. These measurements cover the entry files referenced by the built HTML. Route chunks load on demand.

### Files changed

- Routing and loading use `src/App.tsx`, `src/components/layout/{ResponsiveStoreLayout,MobileStoreShell,RouteContent}.tsx`, and `src/pages/admin/AdminLayout.tsx`.
- Wishlist, comparison and preview changes use `src/context/StoreContext.tsx`, `src/features/account/useAuth.tsx`, `src/features/cart/useCart.tsx`, `src/mobile/MobilePages.tsx`, `src/pages/{WishlistPage,ComparePage,BrandPage}.tsx`, and `src/pages/admin/AdminEnquiriesPage.tsx`. Landmark fixes use `src/pages/{ShopPage,AboutPage,ContactPage,PoliciesPage}.tsx`.
- Browser tests use `scripts/test-release-regression-browser.mjs`, `scripts/test-admin-orders-browser.mjs`, and `scripts/test-admin-products-browser.mjs`. This audit update is in `AUDIT/FRONTEND_COMPLETION_PLAN.md`.

### Verification

- Initial serial run across 17 repository browser files returned **33 passed, 1 failed, 0 skipped**. The new wishlist case used incomplete catalogue fixtures. With the fixture corrected, a focused run returned **4 passed, 1 failed, 0 skipped** and exposed the wishlist restoration race.
- After preserving edits during restoration, both focused release cases passed **2 passed, 0 failed, 0 skipped**. The wishlist case held the session response open while creating saved selections, restored them after refresh, forced a conflicting second cart write, and verified both products after retry. The route failure case verified a usable navigation shell and recovery by reload.
- The final run executed all 17 `scripts/test-*-browser.mjs` files with `node --test --test-concurrency=1 --test-reporter=tap` against disposable MongoDB on port 27975. It finished in 461.0 seconds with **34 passed, 0 failed, 0 skipped, 0 planned cases unrun**. The accessibility matrix passed all three cases within that total.
- A separate browser smoke test loaded the final production assets against the same local API. It verified that storefront entry avoids admin chunks, the gaming route loads its chunk on demand, protected admin redirects before loading the layout, authorized admin routes load their code and styles, and the tested storefront and admin pages expose a single main landmark. Result **1 passed, 0 failed, 0 skipped**.
- The candidate passed frontend type-check, a production build to a temporary output directory, and all six deterministic demo integrity checks. Backend source supplied the browser fixtures and was compiled to a disposable build directory. The separate backend suite and external provider checks were outside this run.
- Chromium acceptance covers 320×640, 375×640, 390×640, 430×640, 768×850 and 1280×850. The responsive matrix checks keyboard focus visibility, Tab order and trapping, Escape, return focus, field labels and errors, touch-sized layouts, and admin dialogs with long records. The reviewed core actions have visible controls and keyboard access. Physical mobile devices, assistive technology and other browser engines were outside this run.

### Working tree

- The branch remained `codex/backend-foundation-auth` at `aba5400`. The initial state had 40 modified and eight untracked paths. The final state has 50 modified, 14 deleted and 10 untracked paths, with an empty index. Source hashes confirm that the backend matches the initial snapshot. P0–P2 changes and pre-existing files were retained. The checked-in build outputs and build metadata were preserved. `git diff --check` passed with Windows line-ending notices.

### Release assessment

- The frontend release candidate covers the routed customer and staff workflows supported by the current backend. Wishlist, compare, preview publishing and demo enquiries retain their browser-only scope.
- The browser suite verifies local Express and MongoDB integration. Payment and refund cases use synthetic provider data and a simulated gateway. Production readiness still depends on the external gates below.

### External release gates

- Real Razorpay Test Mode payment, signed webhook delivery, verified redelivery, and a full refund remain open. Reconcile older payment bindings and refunds before enabling workers on shared data.
- Approve retailer contact information and policies. Provision the first production admin through the approved process and verify role and access ownership.
- Deployment review, monitoring and alerting, backups and restore drills, and incident procedures still require operational acceptance.

## Homepage presentation restoration

**2026-12-08 · Restored earlier storefront homepage**

- Restored the earlier desktop carousel and homepage section composition, plus the earlier mobile carousel, brand rail, promotional panel, and product sections. The current responsive shells, route handling, cart, account, authentication, checkout, and admin flows remain in place.
- Featured products continue to use the current server catalogue data. Deals and new arrivals now load from the existing product-list API with its supported discount and newest sort parameters. Demo picks come from server-listed catalogue products and remain labeled as not based on sales rankings.
- Product reviews remain omitted because a customer-review backend capability is unavailable. Brand tiles use the existing brand directory derived from current catalogue products. Carousel content still follows the existing browser-local homepage preview configuration.
- The dedicated `/brands` route was also reconnected to its existing desktop slideshow and responsive brand accordion. Their presentation components and styles were already present; the route had been pointing to a plain directory grid.


