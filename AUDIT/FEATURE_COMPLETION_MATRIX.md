# Feature completion matrix

Audit date: 2026-12-07. One row is one inventory unit; grouping is a judgment, not a coverage proof. “Unverified” means integration and tests exist but were not exercised end-to-end during this audit. See main report for test counts. Paths are relative to repository root.

| Feature | Frontend | Backend/service | Database | Connection | Tests/evidence | Status | Remaining work | Priority |
|---|---|---|---|---|---|---|---|---|
| Registration and login | AuthScreen, useAuth | auth/routes, service | users, sessions | Integrated | auth.test; auth browser | Unverified | Run current replica and browser suites | High |
| Logout and session restoration | useAuth | auth/security, config/session | sessions TTL | Integrated | auth.test | Unverified | Verify revocation and store-failure flows in this checkout | High |
| Password change | AccountDetails | PATCH auth/change-password | users, sessions | Integrated | auth.test | Unverified | Run live session tests | High |
| Profile update | AccountDetails | PATCH auth/profile | users.name | Integrated | customer-profile.test | Unverified | Only name editable; validate live tests | Medium |
| Suspended-account login | AuthProvider | customerSecurity, requireAuth | users.securityVersion, sessions | Integrated | customer-security.test | Unverified | Run live race tests | High |
| Homepage discovery | HomePage, MobilePages | public products/categories | products, categories | Integrated | storefront-completion browser | Unverified | Bounded rails; verify current responsive state | Medium |
| Category navigation | CategorySection, CategoryPage | catalog/routes | categories | Integrated | catalog browser | Unverified | Category counts unavailable | Medium |
| Product listings and filters | ShopPage, MobilePages | catalog/list | products | Integrated | catalog.test, catalog browser | Unverified | Brand facets incomplete; rerun tests | High |
| Product details and images | ProductDetailPage, ProductImage | GET products/:slug | products | Integrated | catalog browser | Unverified | Image fallback and mobile rendering need current browser check | High |
| Search suggestions | HeaderSearch, MobilePages | GET products?q | products | Integrated | catalog browser | Unverified | Bounded search; verify debounce | Medium |
| Brand discovery and series | BrandsPage, BrandPage | product brand filter | products.brandId | Partial | storefront-completion browser | Partial | Directory and filter derive from first 24 featured-sorted products; no series filter | Medium |
| Gaming discovery | GamingPage | bounded shared catalogue | products, categories | Partial | gaming browser | Partial | Gaming rails only see bounded shared sample | Medium |
| Cart mutations and stock | useCart, CartPage, CartDrawer | cart/routes and service | carts, products | Integrated | cart.test, cart browser | Unverified | Replica tests required; no guest cart | High |
| Cart revision and synchronization | useCart, BroadcastChannel | expectedRevision | carts.revision | Integrated | cart.test | Unverified | Replay conflicts; cross-device refresh required | High |
| Checkout preview and address | CheckoutPage | GET checkout/preview | cart and products | Integrated | orders.test, checkout browser | Unverified | Manual address only; no independent quote TTL | High |
| Checkout idempotency and reservation | CheckoutPage | Orders.checkout | orders, carts, products, catalogAudit | Partial | orders.test | Partial | Payment/expiry lock missing; validate races | Critical |
| Order history and details | checkout/Orders | GET orders | orders, razorpayPayments/refunds | Integrated | customer-profile.test | Unverified | Run isolation and display tests | High |
| Cancellation and return | Orders, admin orders | orders/routes, queueRefund | orders, inventory, refunds | Partial | orders.test, payment-lifecycle | Partial | Unresolved attempt can race cancellation; refund validation gaps | Critical |
| Payment initiation and launch locking | Checkout, razorpay.ts | Payments.start | razorpayOrders | Partial | payment-lifecycle.test | Partial | No durable cross-device launch identity/lock | Critical |
| Payment verification | razorpay.ts | Payments.verify, gateway | bindings, attempts, orders | Partial | razorpay and lifecycle tests | Partial | Synthetic boundary only; launch races remain | Critical |
| Webhooks and event ordering | No customer screen | raw webhook, Payments.webhook | razorpayEvents | Partial | razorpay, lifecycle tests | Partial | Actual delivery unverified; late and missing events need operations | Critical |
| Reconciliation and late capture | AdminPaymentsPage | Payments.sweep | bindings, attempts, events | Partial | payment-lifecycle.test | Partial | Unscheduled old bindings; launch/expiry race; operator resolution needed | Critical |
| Refund eligibility and recovery | AdminPaymentsPage, Orders | validateRefundEligibility, sweep | razorpayRefunds | Partial | payment-lifecycle.test | Partial | External refund history not established; provider validation needed | Critical |
| Saved addresses | AccountAddresses read-only | No CRUD API | browser mock only | Frontend only | No server operation tests | Frontend only | Validated owner-scoped CRUD and default required if offered | Medium |
| Wishlist | WishlistPage, MobilePages | No wishlist API | localStorage IDs | Frontend only | storefront browser partial | Frontend only | Backend optional for cross-device persistence | Low |
| Product requests and enquiries | EnquiryPage, AccountRequests, AdminEnquiries | No request API | browser context/mockRequests | Frontend only | Demo checks only | Frontend only | Durable submission, owner listing and admin queue if offered | High |
| Saved payment methods | AccountCards hidden by config | No tokenization flow | mockCards only | Missing | None | Missing | Provider-supported tokens only if product requires | Low |
| Shipment tracking | Orders details says unavailable | No shipment API | none | Missing | None | Missing | Add only if delivery carrier integration required | Medium |
| Reviews and ratings | ReviewsSection unused | No reviews API | mock data | Missing | None | Missing | Defer or remove unsupported affordances | Low |
| Admin overview | AdminDashboardOverview | admin/overview | aggregated collections | Integrated | admin-overview.test | Unverified | Reconcile metrics against provider and test at scale | High |
| Admin products and publication | AdminProductsPage | admin catalog routes | products, catalogAudit | Integrated | catalog.test, admin-products browser | Unverified | Current live replica and browser tests not run | High |
| Admin inventory | AdminInventoryPage | stock and history routes | products, catalogAudit | Integrated | catalog.test, admin-inventory browser | Unverified | Validate concurrent edits in live tests | High |
| Admin orders and fulfilment | AdminOrdersPage | admin/orders routes | orders, orderHistory | Partial | orders.test, admin-orders browser | Partial | Payment lifecycle and returns remain financial-risk dependent | High |
| Admin payment and refund views | AdminPaymentsPage | admin payments/refunds | razorpay records | Partial | admin-payments tests | Partial | Read-only; provider reconciliation and full refund history incomplete | High |
| Admin payment exceptions | AdminPaymentExceptionsPage | admin/payment-exceptions | bindings and attempts | Partial | admin-payments tests | Partial | Not a comprehensive provider-side exception ledger | High |
| Admin customers | AdminCustomersPage | admin/customers | users, orders | Integrated | admin-customers.test | Unverified | Replica and browser not run this audit | Medium |
| Admin suspension and reactivation | AdminCustomersPage | customer-security routes | users, sessions, audit | Partial | customer-security.test | Partial | Explicitly disabled in production | High |
| Admin archive restoration | AdminArchivePage | POST products/:slug/restore | products, catalogAudit | Integrated | admin-overview.test | Unverified | Requires valid category relations; tests not run now | Medium |
| Admin activity history | AdminHistoryPage | GET admin/activity | catalogAudit, orderHistory, customerSecurityAudit, razorpayEvents | Partial | admin-overview.test | Partial | Only recorded events; union pagination needs scale assessment | Medium |
| Admin categories and brands | AdminCategoriesBrandsPage | category write API exists | categories; local brand state | Disconnected | catalog.test | Disconnected | UI still uses StoreContext/mock; API writes not wired | High |
| Admin global search | AdminLayout | admin/orders?q | orders | Partial | admin-orders browser | Partial | Only order search; no cross-module global search | Low |
| Admin settings | AdminSettingsPage | No settings API | localStorage | Frontend only | No meaningful persistence tests | Frontend only | Misleading demo reset and browser-only controls | Medium |
| Admin storefront builder | AdminHomepageBuilderPage | No CMS API | localStorage | Disconnected | Demo tests | Disconnected | Customer homepage no longer consumes local builder; persist only if needed | Medium |
| Responsive storefront | ResponsiveStoreLayout, MobilePages | Shared APIs | same records | Partial | catalog/checkout browser | Partial | Only prior targeted viewport tests; full screen matrix not rerun | Medium |
| Responsive admin | AdminLayout/admin.css | same admin APIs | same records | Partial | admin-overview browser | Partial | Mobile drawer exists; broader device coverage missing | Medium |
| Production admin provisioning | provision-admin CLI | provisionFirstAdmin | adminProvisioning, users | Backend only | admin-provisioning.test | Backend only | CLI explicitly development-only; approved production bootstrap missing | Critical |
| Managed promotions | Homepage static rails | No CMS API | local mock configuration | Missing | None | Missing | Only necessary if merchants need remote promotions | Low |
| Category and brand facets | Filters and categories | No complete facet endpoint | products/categories | Missing | None | Missing | Add only for accurate dynamic counts and complete brand filters | Medium |
| Account settings and contact preferences | AccountDetails | Profile name, password only | users | Partial | auth/profile tests | Partial | No other persisted settings; define product requirements | Low |

Evidence entry points: [App routes](../src/App.tsx), [backend mount and middleware](../server/src/app.ts), [test directory](../server/test), [browser scripts](../scripts).
