# Payment transition design

One durable launch belongs to one shop order and its owner. A browser operation UUID identifies exact retries. A distinct UUID cannot receive the same checkout grant. The binding stores a server-generated launch ID, the provider order, and whether checkout details were issued. Provider payment IDs remain separate because Razorpay can report multiple payment observations for its order.

| Situation | Transition |
|---|---|
| First start for an active reservation | Claim the launch and write the order in one transaction. Persist the binding before making the provider request. |
| Creation response lost or process interrupted | Recover by the original receipt. An empty lookup never authorizes another create. |
| Provider order ready | Issue checkout details in a transaction that writes the order, so cancellation or expiry cannot pass a stale check. The same operation can replay the grant while the order remains payable. |
| Cancellation before issuance | Cancel and release in the existing transaction. An in-flight provider create may finish, but its checkout grant cannot be issued. |
| Cancellation after issuance | Return a conflict while the reservation remains open. A closed browser, failed observation or empty lookup cannot establish provider finality. |
| Reservation deadline | Keep the existing inventory deadline. The order can expire and release stock once. A subsequent capture becomes a reconciliation exception and requires staff review. It cannot resurrect the order or authorize an automatic refund. |
| Authenticated capture before the deadline | Confirm and consume the active reservation in the order transaction. Authorization alone never confirms. A delayed authorization or failure cannot overwrite capture. |
| Existing binding without launch metadata | Treat checkout as potentially issued. Reconcile through existing provider references and do not issue a fresh grant. |

Razorpay controls the actual payment window once credentials are delivered. The launch lock scopes issuance and provider creation to one operation. It cannot revoke a provider window already opened by the customer. [Razorpay order states](https://razorpay.com/docs/api/orders/fetch-with-id/)
