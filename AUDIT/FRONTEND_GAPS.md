# Frontend gaps

Audit date: 2026-12-07. See [feature matrix](FEATURE_COMPLETION_MATRIX.md) for all 49 inventory items and [API matrix](API_INTEGRATION_MATRIX.md) for endpoint consumers. This report describes current gaps; it does not prescribe a redesign.

## Customer account and shopping

- **Saved addresses:** current account display is browser-held/read-only. No server CRUD/default API exists. Checkout accepts the current address in its request; do not imply this is a durable saved address.
- **Wishlist:** stored as local browser identifiers. It does not synchronize across devices or browsers.
- **Product requests/enquiries:** customer history and admin queue use demo/context data. There is no durable API-backed submission/history/triage flow.
- **Saved payment methods:** no supported tokenization flow was found. The mock-card affordance is hidden; do not store or collect raw card details.
- **Order history/details:** connected to owner-scoped server endpoints and displays order/payment/refund state. Tracking information is unavailable because the backend has no trusted shipment source.
- **Product reviews:** visible/shared mock data is not backed by an API; the reviews section is unused. Avoid presenting sample ratings as customer-submitted authoritative reviews.
- **Store discovery:** brand/series and gaming discovery are based on a bounded catalogue sample; some category/search facets and accurate counts are absent. Avoid suggesting the sample is a complete directory.

## Admin surfaces

- Products, inventory, orders, overview, customer records/security UI, payments/refunds/exceptions, activity and archive have live API paths. Their current end-to-end behavior still requires current replica-set/browser verification.
- Category/brand management remains attached to local StoreContext even though category write APIs exist; wire it to those endpoints before relying on persistence. No corresponding brand API was found.
- Homepage builder, banners/deals/announcement, admin settings and enquiry management use local/demo state or lack backend persistence. Admin global search is limited to orders.
- Customer suspension/reactivation UI is present but its backend routes intentionally reject production use. Do not present this as an available production control.

## Verification gaps

- Loading, empty, error and expired-session handling should be rechecked in live flows for every connected page; source presence alone does not prove all branches are handled.
- Verify profile/order/admin data after hard refresh and in another browser session to distinguish server persistence from cached/context state.
- Run all existing browser scripts against a disposable seeded replica-set environment. This audit did not execute them.
- Recheck responsive customer and admin workflows on the supported viewport matrix; only source and prior test artifacts were inspected in this audit.
- Keep demo fixtures clearly separated from server-authoritative customer/order/payment data and label demo-only actions so operators do not mistake local state for persisted records.
