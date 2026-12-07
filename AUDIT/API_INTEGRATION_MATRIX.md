# API integration matrix

Routes enumerated from [app mounts](../server/src/app.ts), [orders](../server/src/orders/routes.ts), [catalog](../server/src/catalog/routes.ts), [auth](../server/src/auth/routes.ts), [cart](../server/src/cart/routes.ts), [admin payments](../server/src/payments/adminRoutes.ts), [customer admin](../server/src/auth/adminCustomerRoutes.ts), and [overview](../server/src/admin/overview.ts). Admin authorization is enforced at the parent mount; origin applies to non-webhook writes and CSRF is enforced by write routers. “Existing test” means code present, not necessarily executed in this audit. No pagination is implied for detail and write endpoints.

| Method | Route | Access | Validation | Service and persistence | Frontend consumer | Existing test | Status |
|---|---|---|---|---|---|---|---|
| GET | /health; /api/health | Public | empty query | app.ts / mongoose readyState | Operations; no UI | mongo.test | Unverified |
| POST | /api/webhooks/razorpay | Provider signature; only when configured | raw JSON 64KB, signature, event id; IP limit | app.ts; Payments.webhook; razorpayEvents | Razorpay; no UI | razorpay, payment-lifecycle | Unverified |
| POST | /api/auth/csrf | Origin/bootstrap header | empty body, IP quota | auth/routes; sessions | services/api.ts | auth | Unverified |
| POST | /api/auth/register | Origin + CSRF | strict registration, quota | registerCustomer; users | AuthScreen | auth | Unverified |
| POST | /api/auth/login | Origin + CSRF | strict credentials, IP/email quotas | verifyLogin; users/sessions | useAuth | auth | Unverified |
| GET | /api/auth/me | Session | identity and credential tag | authenticatedUser; users/sessions | useAuth | auth | Unverified |
| PATCH | /api/auth/profile | Session + CSRF | strict name, per-user quota | updateProfile; users | AccountDetails | customer-profile | Unverified |
| POST | /api/auth/logout | CSRF + session cookie | empty body | destroySession; sessions | useAuth | auth | Unverified |
| PATCH | /api/auth/change-password | Session + CSRF | passwordChange, quota | changePassword; users/sessions | AccountDetails | auth | Unverified |
| GET | /api/products | Public | listing filters, bounds, pagination | Catalog.list; products/categories | services/catalog.ts | catalog | Unverified |
| GET | /api/products/:slug | Public | slug, empty query | Catalog.product; products | ProductDetailPage/MobilePages | catalog | Unverified |
| GET | /api/categories | Public | empty query | categoryTree; categories | catalog.ts, admin forms | catalog | Unverified |
| GET | /api/categories/:slug | Public | slug, empty query | categoryTree; categories | No identified consumer | catalog | Backend only |
| GET | /api/cart | Session | empty query/body | Carts.read; carts/products | useCart | cart | Unverified |
| POST | /api/cart/items | Session + CSRF | productId, quantity, expectedRevision | Carts.set increment; carts/products | useCart | cart | Unverified |
| PATCH | /api/cart/items/:productId | Session + CSRF | slug, quantity, expectedRevision | Carts.set absolute; carts/products | useCart | cart | Unverified |
| DELETE | /api/cart/items/:productId | Session + CSRF | slug, expectedRevision | Carts.remove; carts | useCart | cart | Unverified |
| DELETE | /api/cart | Session + CSRF | expectedRevision | Carts.remove; carts | useCart | cart | Unverified |
| GET | /api/checkout/preview | Session | empty query | Orders.preview; carts/products | CheckoutPage | orders | Unverified |
| POST | /api/checkout | Session + CSRF | checkoutInput, payment quota | Orders.checkout transaction; Payments.start; orders/products/carts | CheckoutPage | orders, checkout browser | Unverified |
| GET | /api/orders | Session + owner | page, limit ≤100 | Orders.list; orders | AccountOrders | customer-profile, orders | Unverified |
| GET | /api/orders/:id | Session + owner | UUID, empty query | Orders.detail; payment summary | AccountOrderDetail | customer-profile | Unverified |
| POST | /api/orders/:id/cancel | Session + owner + CSRF | UUID, empty body, payment quota | Orders.cancel, queueRefund | AccountOrderDetail | orders, lifecycle | Unverified |
| POST | /api/orders/:id/payment | Session + owner + CSRF; gateway configured | UUID, empty body, quota | Payments.start; razorpayOrders | AccountOrderDetail | payment-lifecycle | Unverified |
| POST | /api/orders/:id/payment/verify | Session + owner + CSRF; gateway configured | UUID, signature, quota | Payments.verify; Razorpay fetch, orders, payments | razorpay.ts | razorpay, lifecycle | Unverified |
| GET | /api/admin/products | Admin session | adminListing, page ≤100 | Catalog.list; products/categories | AdminProducts/Inventory/Archive | catalog | Unverified |
| GET | /api/admin/products/:slug | Admin session | slug, empty query | Catalog.product; products | Inventory detail | catalog | Unverified |
| GET | /api/admin/products/:slug/stock/history | Admin session | slug and bounded page | Catalog.stockHistory; catalogAudit | Inventory detail | catalog | Unverified |
| POST | /api/admin/products | Admin + CSRF + admin quota | createProduct | Catalog.createProduct transaction | AdminProducts | catalog | Unverified |
| PATCH | /api/admin/products/:slug | Admin + CSRF + admin quota | editProduct, expectedUpdatedAt | Catalog.editProduct transaction | AdminProducts | catalog | Unverified |
| PATCH | /api/admin/products/:slug/publication | Admin + CSRF + admin quota | published boolean | Catalog.setPublication | AdminProducts | catalog | Unverified |
| DELETE | /api/admin/products/:slug | Admin + CSRF + admin quota | slug, empty body | Catalog.setPublication archive, not physical delete | AdminProducts | catalog | Unverified |
| POST | /api/admin/products/:slug/restore | Admin + CSRF + admin quota | slug, empty body/query | Catalog.restore transaction; category checks | AdminArchive | admin-overview | Unverified |
| POST | /api/admin/products/:slug/stock | Admin + CSRF + admin quota | idempotency UUID, delta, reason | Catalog.adjustStock transaction | AdminInventory/Products | catalog | Unverified |
| POST | /api/admin/categories | Admin + CSRF + admin quota | createCategory | Catalog.createCategory | No identified admin UI consumer | catalog | Backend only |
| PATCH | /api/admin/categories/:slug | Admin + CSRF + admin quota | editCategory | Catalog.editCategory | No identified admin UI consumer | catalog | Backend only |
| DELETE | /api/admin/categories/:slug | Admin + CSRF + admin quota | slug and empty body | Catalog.deleteCategory | No identified admin UI consumer | catalog | Backend only |
| GET | /api/admin/orders | Admin | bounded list, filters/sort | Orders.adminList; orders/users | AdminOrders | orders | Unverified |
| GET | /api/admin/orders/:id | Admin | UUID, empty query | Orders.detail/adminDetails; orders/payments | AdminOrders | orders | Unverified |
| GET | /api/admin/orders/:id/history | Admin | UUID, pagination | Orders.adminHistory; orderHistory | AdminOrders | orders | Unverified |
| PATCH | /api/admin/orders/:id/status | Admin + CSRF + admin quota | UUID, action enum | Orders.fulfil | AdminOrders | orders | Unverified |
| POST | /api/admin/orders/:id/cancel | Admin + CSRF + quotas | UUID, reason | Orders.adminCancel; refund queue | AdminOrders | orders, lifecycle | Unverified |
| POST | /api/admin/orders/:id/returns | Admin + CSRF + admin quota | UUID, reason, sellable true | Orders.receiveReturn | No identified consumer | orders | Backend only |
| GET | /api/admin/customers | Admin | bounded filters/sort | AdminCustomers.list; users/orders | AdminCustomers | admin-customers | Unverified |
| GET | /api/admin/customers/:id | Admin | ObjectId, empty query | AdminCustomers.detail | AdminCustomers | admin-customers | Unverified |
| GET | /api/admin/customers/:id/activity | Admin | ObjectId, pagination | AdminCustomers.activity | AdminCustomers | admin-customers | Unverified |
| GET | /api/admin/customers/:id/audit | Admin | ObjectId, pagination | AdminCustomers.audit | AdminCustomers | admin-customers | Unverified |
| POST | /api/admin/customer-security/:id/suspend | Admin + CSRF; non-production only | ObjectId, reason, admin quota | setCustomerActive transaction | AdminCustomers | customer-security | Unverified |
| POST | /api/admin/customer-security/:id/reactivate | Admin + CSRF; non-production only | ObjectId, reason, admin quota | setCustomerActive transaction | AdminCustomers | customer-security | Unverified |
| GET | /api/admin/payments | Admin | bounded filters/sort | AdminPaymentReads.payments | AdminPayments | admin-payments | Unverified |
| GET | /api/admin/payments/:orderId | Admin | UUID, empty query | AdminPaymentReads.detail | AdminPayments | admin-payments | Unverified |
| GET | /api/admin/refunds | Admin | bounded filters/sort | AdminPaymentReads.refunds | AdminRefunds | admin-payments | Unverified |
| GET | /api/admin/payment-exceptions | Admin | bounded pagination | AdminPaymentReads.exceptions | AdminPaymentExceptions | admin-payments | Unverified |
| GET | /api/admin/overview | Admin | empty query | adminOverview aggregations | AdminDashboardOverview | admin-overview | Unverified |
| GET | /api/admin/activity | Admin | type, actor, entity, dates, bounded pages | adminOverview union aggregation | AdminHistoryPage | admin-overview | Unverified |

No backend address, wishlist, request, brand directory, review, promotion, settings, series-filter or shipping-tracking routes were found. Admin category UI is local despite existing write endpoints. Test-mode payment routes and webhook are mounted only when Razorpay configuration is complete. There is no identified public frontend consumer of category detail. No missing frontend URL is claimed without a traced request.
