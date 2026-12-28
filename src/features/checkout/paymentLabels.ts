export function refundLabel(status:string, lastFailureAt?:string) {
  switch (status) {
    case 'requested': return lastFailureAt ? 'Refund queued · outcome unconfirmed' : 'Refund queued';
    case 'pending': return lastFailureAt ? 'Refund processing · outcome unconfirmed' : 'Refund processing';
    case 'processed': return 'Refunded';
    case 'failed': return 'Refund failed';
    case 'partially_refunded': return 'Partially refunded';
    default: return 'Refund status unresolved';
  }
}

export function providerPaymentLabel(status?:string) {
  switch (status) {
    case 'authorized': return 'Authorized · capture not confirmed';
    case 'captured': return 'Captured by provider';
    case 'failed': return 'Provider reported failure';
    default: return 'Provider payment status unavailable';
  }
}
