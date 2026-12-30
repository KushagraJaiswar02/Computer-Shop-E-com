import { formatDateTime } from '../../lib/utils';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { AlertTriangle, ArrowRight, CheckCircle2, CreditCard, Link2Off, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { amount, useLoad } from '../../features/checkout/Orders';
import { providerPaymentLabel, refundLabel } from '../../features/checkout/paymentLabels';
import {
  AdminButton,
  AdminModal,
  CopyChip,
  EmptyState,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
  type StatusTone,
} from './AdminUi';

type OrderInfo = { id?: string; status?: string; paymentStatus?: string; customerName?: string; customerEmail?: string };
type Refund = {
  orderId: string;
  paymentId: string;
  amount: number;
  status: string;
  providerRefundId?: string;
  createdAt: string;
  updatedAt: string;
  lastFailureAt?: string;
  reason?: string;
  order?: OrderInfo;
  sendAttempts?: number;
  nextAttempt?: string;
  lastError?: { kind: string; message: string };
  needsAttentionAt?: string;
  stoppedAt?: string;
};
type ExternalRefund = { _id: string; amount: number; status: string; createdAt: string; releasedAt?: string; releaseReason?: string };
type Attempt = {
  id?: string;
  _id?: string;
  internalPaymentId?: string;
  status?: string;
  providerStatus?: string;
  amountMinor?: number;
  currency?: string;
  createdAt?: string;
  updatedAt?: string;
  verifiedAt?: string;
  failureCode?: string;
};
type Binding = {
  orderId: string;
  provider: string;
  providerOrderId?: string;
  amountMinor: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
};
type PaymentRow = { binding: Binding; attempt?: Attempt; order?: OrderInfo; refund?: Refund; paymentState: string };
type Detail = {
  binding: {
    _id: string;
    provider: string;
    providerOrderId?: string;
    amountMinor: number;
    currency: string;
    createdAt: string;
    updatedAt: string;
  };
  attempts: Attempt[];
  refund?: Refund;
  externalRefunds?: ExternalRefund[];
  order?: OrderInfo | null;
  events: {
    _id: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    tries: number;
    event: {
      status: string;
      providerPaymentId?: string;
      providerOrderId?: string;
      refundId?: string;
      occurredAtSeconds?: number;
    };
  }[];
};
type Exception = {
  kind: string;
  paymentId?: string;
  orderId?: string;
  orderFound: boolean;
  providerOrderId?: string;
  status: string;
  providerStatus?: string;
  createdAt?: string;
  updatedAt: string;
  issues: string[];
  orderStatus?: string;
  orderPaymentStatus?: string;
  refundStatus?: string;
  refundId?: string;
  amountMinor?: number;
  notices?: number;
  lastError?: string;
};

const fmt = (value?: string) => (value ? formatDateTime(value) : 'Not recorded');
const label = (value: string) => value.replace(/_/g, ' ');
const paymentTone = (state: string): StatusTone => {
  if (['paid', 'processed', 'captured'].includes(state)) return 'success';
  if (['processing', 'requested'].includes(state)) return 'info';
  if (['pending', 'reconciliation'].includes(state)) return 'warning';
  if (['failed'].includes(state)) return 'danger';
  return 'neutral';
};

const issueText: Record<string, string> = {
  missing_order: 'Associated shop order is missing',
  missing_binding: 'Provider order binding is missing',
  amount_or_currency_mismatch: 'Payment and order amount or currency differ',
  provider_order_mismatch: 'Provider order identifiers differ',
  reconciliation_required: 'Payment requires reconciliation',
  outcome_pending_investigation: 'Payment processing needs investigation',
  capture_order_needs_investigation: 'Captured payment and order state need investigation',
  payment_order_status_mismatch: 'Paid payment and order payment status differ',
  refund_missing_payment: 'Refund has no matching payment record',
  refund_payment_mismatch: 'Refund and payment records differ',
  refund_needs_followup: 'Refund needs follow-up',
  external_refund_needs_review: 'Refunded in Razorpay. Fulfilment is blocked until this is resolved.',
  webhook_event_not_applied: 'A Razorpay notification could not be matched to a shop record.',
  provider_check_error: 'The provider lookup failed. The payment outcome is unconfirmed.',
  provider_check_mismatch: 'Provider records did not match the shop payment details.',
  provider_check_unresolved: 'The provider lookup did not establish a final payment outcome.',
};
const issueTitle: Record<string, string> = {
  missing_order: 'Payment without a shop order',
  missing_binding: 'Payment not linked to a checkout',
  amount_or_currency_mismatch: 'Amount does not match the order',
  provider_order_mismatch: 'Razorpay order does not match',
  reconciliation_required: 'Payment was not applied to its order',
  outcome_pending_investigation: 'Payment still being processed',
  capture_order_needs_investigation: 'Money received for an unpaid order',
  payment_order_status_mismatch: 'Payment and order disagree',
  refund_missing_payment: 'Refund without a payment',
  refund_payment_mismatch: 'Refund does not match the payment',
  refund_needs_followup: 'Refund not finished',
  external_refund_needs_review: 'Refund made in Razorpay',
  webhook_event_not_applied: 'Payment not linked to this shop',
  provider_check_error: 'Payment check failed',
  provider_check_mismatch: 'Razorpay details do not match',
  provider_check_unresolved: 'No completed payment found',
};
/** What to do about it, in the shop's words. */
const issueAdvice: Record<string, string> = {
  webhook_event_not_applied:
    'Look the payment up in Razorpay. It usually belongs to a test, or to another site using the same Razorpay account. If a customer of this shop paid, refund it there.',
  provider_check_unresolved:
    'Usually the customer closed the payment window. Nothing to do unless they say they were charged; then look the order up in Razorpay.',
  provider_check_error: 'The shop checks again on its own. If this stays for a day, look the order up in Razorpay.',
  provider_check_mismatch: 'Compare the amount and payment with Razorpay before sending anything out.',
  missing_order: 'Look the payment up in Razorpay. If money was taken, refund it there.',
  capture_order_needs_investigation: 'Do not dispatch yet. The shop normally refunds this on its own; check the refund on the order.',
  reconciliation_required: 'Do not dispatch yet. Compare the order with Razorpay, and check whether a refund has started.',
  outcome_pending_investigation: 'Give it a few minutes. If it stays here, compare the order with Razorpay.',
  refund_needs_followup: 'Refunds are retried automatically. If it is marked failed, open Refunds to retry it.',
};
const confirmedIssues = new Set([
  'missing_order',
  'missing_binding',
  'amount_or_currency_mismatch',
  'provider_order_mismatch',
  'refund_missing_payment',
  'refund_payment_mismatch',
]);
const issueDescription = (kind: string, issue: string) =>
  kind === 'binding' && issue === 'missing_order'
    ? 'The binding has no matching shop order or recorded attempt.'
    : Object.prototype.hasOwnProperty.call(issueText, issue)
      ? issueText[issue]
      : 'Unrecognized check result. Review the technical code.';
const eventProcessing = (status: string) =>
  status === 'retry'
    ? 'Needs retry'
    : status === 'pending'
      ? 'Waiting to be handled'
      : status === 'done'
        ? 'Handled'
        : 'Unrecognized processing status';

function PaymentDetail({ id, close }: { id: string; close: () => void }) {
  const { data, error, reload } = useLoad<Detail>(`/api/admin/payments/${encodeURIComponent(id)}`);
  return (
    <AdminModal title={`Payment for order ${id}`} onClose={close} wide>
      {error && (
        <p role="alert" className="au-error">
          {error}{' '}
          <AdminButton size="sm" onClick={reload}>
            Retry
          </AdminButton>
        </p>
      )}
      {!data && !error && <LoadingSkeleton rows={3} label="Loading payment details" />}
      {data && (
        <div className="au-stack">
          <Panel title="Provider order">
            <p>
              {data.binding.provider} · {data.binding.providerOrderId ?? 'Not assigned'}
            </p>
            <p className="au-num">
              {amount(data.binding.amountMinor)} {data.binding.currency} · Created {fmt(data.binding.createdAt)} ·
              Updated {fmt(data.binding.updatedAt)}
            </p>
            <p>
              Shop order{' '}
              {data.order ? (
                <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(id)}`}>
                  {id}
                </Link>
              ) : (
                'not found'
              )}
            </p>
            {data.order && (
              <p className="au-muted">
                {data.order.customerName ?? 'Customer unavailable'} · {data.order.customerEmail ?? 'Email unavailable'}{' '}
                · Order {data.order.status} · Order payment {data.order.paymentStatus}
              </p>
            )}
          </Panel>
          <Panel title="Payment attempts">
            {data.attempts.length ? (
              data.attempts.map(attempt => (
                <div className="au-preview" style={{ marginBottom: '10px', padding: '12px' }} key={attempt._id}>
                  <p className="au-num">
                    Internal {attempt.internalPaymentId ?? 'Not recorded'} · Razorpay {attempt._id}
                  </p>
                  <p>
                    {amount(attempt.amountMinor ?? 0)} {attempt.currency} · Shop record {attempt.status} ·{' '}
                    {providerPaymentLabel(attempt.providerStatus)}
                  </p>
                  <p className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                    Created {fmt(attempt.createdAt)} · Updated {fmt(attempt.updatedAt)} · Verified{' '}
                    {fmt(attempt.verifiedAt)}
                    {attempt.failureCode && ` · Failure ${attempt.failureCode}`}
                  </p>
                </div>
              ))
            ) : (
              <p className="au-muted">No payment attempt recorded.</p>
            )}
            <small className="au-muted">Up to 100 recent attempts are shown.</small>
          </Panel>
          <Panel title="Refund">
            {data.refund ? (
              <>
                <p>
                  {amount(data.refund.amount)} · {refundLabel(data.refund.status, data.refund.lastFailureAt)} · Payment{' '}
                  {data.refund.paymentId}
                </p>
                <p className="au-muted">
                  Razorpay refund {data.refund.providerRefundId ?? 'Not assigned'} · Created {fmt(data.refund.createdAt)}{' '}
                  · Updated {fmt(data.refund.updatedAt)}
                </p>
              </>
            ) : (
              <p className="au-muted">No refund record.</p>
            )}
          </Panel>
          {!!data.externalRefunds?.length && (
            <Panel title="Refunds made in Razorpay">
              {data.externalRefunds.map(row => (
                <p key={row._id}>
                  {amount(row.amount)} · {refundLabel(row.status)} · {row._id} · {fmt(row.createdAt)}
                  {row.releasedAt && ` · Released for dispatch: ${row.releaseReason}`}
                </p>
              ))}
            </Panel>
          )}
          <Panel title="Webhook events">
            {data.events.length ? (
              data.events.map(event => (
                <div className="au-preview" style={{ marginBottom: '10px', padding: '12px' }} key={event._id}>
                  <p className="au-num">
                    {event._id} · Event {event.event.status} · {eventProcessing(event.status)}
                  </p>
                  <p className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                    Payment {event.event.providerPaymentId ?? 'Not recorded'} · Refund{' '}
                    {event.event.refundId ?? 'Not recorded'} · Occurred{' '}
                    {event.event.occurredAtSeconds === undefined
                      ? 'Not recorded'
                      : formatDateTime(event.event.occurredAtSeconds * 1000)}{' '}
                    · Received {fmt(event.createdAt)} · Attempts {event.tries}
                  </p>
                </div>
              ))
            ) : (
              <p className="au-muted">No matching recorded events.</p>
            )}
            <small className="au-muted">Up to 100 recent recorded events are shown.</small>
          </Panel>
        </div>
      )}
    </AdminModal>
  );
}

function Filters({
  search,
  setSearch,
  status,
  setStatus,
  from,
  setFrom,
  to,
  setTo,
  sort,
  setSort,
  statuses,
}: {
  search: string;
  setSearch: (v: string) => void;
  status: string;
  setStatus: (v: string) => void;
  from: string;
  setFrom: (v: string) => void;
  to: string;
  setTo: (v: string) => void;
  sort: string;
  setSort: (v: string) => void;
  statuses: string[];
}) {
  return (
    <div className="au-toolbar">
      <label className="au-search">
        <Search size={16} />
        <input
          aria-label="Search records"
          placeholder="Search order or provider ID…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </label>
      <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {statuses.map(s => (
          <option key={s} value={s}>
            {label(s)}
          </option>
        ))}
      </select>
      <label className="au-actions" style={{ gap: '6px' }}>
        <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
          From
        </span>
        <input aria-label="From date (India time)" type="date" value={from} onChange={e => setFrom(e.target.value)} />
      </label>
      <label className="au-actions" style={{ gap: '6px' }}>
        <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
          To
        </span>
        <input aria-label="To date (India time)" type="date" value={to} onChange={e => setTo(e.target.value)} />
      </label>
      <select aria-label="Sort records" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="date-desc">Newest first</option>
        <option value="date-asc">Oldest first</option>
        <option value="amount-desc">Highest amount</option>
        <option value="amount-asc">Lowest amount</option>
      </select>
    </div>
  );
}

function useFilters() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState('date-desc');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const update = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };
  const params = new URLSearchParams({ page: String(page), limit: '20', sort });
  if (query) params.set('q', query);
  if (status) params.set('status', status);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return {
    params,
    page,
    setPage,
    props: {
      search,
      setSearch,
      status,
      setStatus: update(setStatus),
      from,
      setFrom: update(setFrom),
      to,
      setTo: update(setTo),
      sort,
      setSort: update(setSort),
    },
  };
}

export function AdminPaymentsPage() {
  const filters = useFilters();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useLoad<{ payments: PaymentRow[]; total: number }>(
    `/api/admin/payments?${filters.params}`
  );
  const selected = params.get('order');
  return (
    <div className="au-stack">
      <PageHeading title="Payments" description="Provider order bindings and recorded payment attempts." />
      <Filters {...filters.props} statuses={['pending', 'processing', 'paid', 'failed', 'reconciliation']} />
      {error && (
        <Panel>
          <p role="alert" className="au-error">
            {error}{' '}
            <AdminButton size="sm" onClick={reload}>
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}
      {!data && !error && <LoadingSkeleton rows={5} label="Loading payments" />}
      {data && !data.payments.length && (
        <EmptyState
          icon={<CreditCard size={20} />}
          title="No matching payments"
          description="No payment bindings or attempts match these filters."
        />
      )}
      {!!data?.payments.length && (
        <div className="au-table-wrap">
          <table className="au-table">
            <thead>
              <tr>
                <th>Order and customer</th>
                <th>Amount</th>
                <th>Provider IDs</th>
                <th>Payment</th>
                <th>Order</th>
                <th>Order refund</th>
                <th>Created</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.payments.map(row => (
                <tr key={`${row.binding.orderId}:${row.attempt?.id ?? 'pending'}`}>
                  <td data-label="Order">
                    <strong className="au-num">{row.binding.orderId}</strong>
                    <small className="block au-muted">{row.order?.customerName ?? 'Customer unavailable'}</small>
                    <small className="block au-muted">{row.order?.customerEmail ?? 'Email unavailable'}</small>
                  </td>
                  <td data-label="Amount" className="au-num">
                    <strong>
                      {amount(row.attempt?.amountMinor ?? row.binding.amountMinor)} {row.binding.currency}
                    </strong>
                  </td>
                  <td data-label="Provider">
                    <span>{row.binding.provider}</span>
                    <small className="block au-muted au-num">{row.binding.providerOrderId ?? 'Order pending'}</small>
                    <small className="block au-muted au-num">{row.attempt?.id ?? 'No payment ID'}</small>
                  </td>
                  <td data-label="Payment">
                    <StatusBadge tone={paymentTone(row.paymentState)} dot>
                      {label(row.paymentState)}
                    </StatusBadge>
                    <small className="block au-muted">{providerPaymentLabel(row.attempt?.providerStatus)}</small>
                  </td>
                  <td data-label="Order status">
                    {row.order?.status ?? 'Order unavailable'} · {row.order?.paymentStatus ?? 'Payment status unavailable'}
                  </td>
                  <td data-label="Order refund">
                    {row.refund ? refundLabel(row.refund.status, row.refund.lastFailureAt) : 'None recorded'}
                    {row.refund?.paymentId && <> · {row.refund.paymentId}</>}
                  </td>
                  <td data-label="Created" className="au-muted">
                    {fmt(row.attempt?.createdAt ?? row.binding.createdAt)}
                  </td>
                  <td data-label="Details">
                    <AdminButton size="sm" onClick={() => setParams({ order: row.binding.orderId })}>
                      View payment
                    </AdminButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <PaginationBar page={filters.page} total={data.total} label="records" onPageChange={filters.setPage} />}
      {selected && <PaymentDetail id={selected} close={() => setParams({})} />}
    </div>
  );
}

export function AdminRefundsPage() {
  const filters = useFilters();
  const [selected, setSelected] = useState<Refund | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState('');
  const { data, error, reload } = useLoad<{ refunds: Refund[]; total: number }>(
    `/api/admin/refunds?${filters.params}`
  );
  return (
    <div className="au-stack">
      <PageHeading title="Refunds" description="Full refunds queued by eligible cancellations or returns." />
      <Filters {...filters.props} statuses={['requested', 'pending', 'processed', 'failed']} />
      {error && (
        <Panel>
          <p role="alert" className="au-error">
            {error}{' '}
            <AdminButton size="sm" onClick={reload}>
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}
      {!data && !error && <LoadingSkeleton rows={5} label="Loading refunds" />}
      {data && !data.refunds.length && (
        <EmptyState
          icon={<RotateCcw size={20} />}
          title="No matching refunds"
          description="No refund records match these filters."
        />
      )}
      {!!data?.refunds.length && (
        <div className="au-table-wrap">
          <table className="au-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Payment</th>
                <th>Refund</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Created</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {data.refunds.map(refund => (
                <tr key={refund.orderId}>
                  <td data-label="Order">
                    <strong className="au-num">{refund.orderId}</strong>
                    <small className="block au-muted">{refund.order?.customerName ?? 'Customer unavailable'}</small>
                  </td>
                  <td data-label="Payment" className="au-num">
                    {refund.paymentId}
                  </td>
                  <td data-label="Refund" className="au-num">
                    {refund.providerRefundId ?? 'Not assigned'}
                  </td>
                  <td data-label="Amount" className="au-num">
                    <strong>{amount(refund.amount)} INR</strong>
                  </td>
                  <td data-label="Status">
                    <StatusBadge tone={paymentTone(refund.status)} dot>
                      {refundLabel(refund.status, refund.lastFailureAt)}
                    </StatusBadge>
                  </td>
                  <td data-label="Created" className="au-muted">
                    {fmt(refund.createdAt)}
                  </td>
                  <td data-label="Details">
                    <AdminButton size="sm" onClick={() => setSelected(refund)}>
                      View refund
                    </AdminButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <PaginationBar page={filters.page} total={data.total} label="records" onPageChange={filters.setPage} />}
      {selected && (
        <AdminModal title="Refund details" onClose={() => setSelected(null)}>
          <div className="au-stack">
            <p>
              Order{' '}
              <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(selected.orderId)}`}>
                {selected.orderId}
              </Link>
            </p>
            <p className="au-num">
              Payment {selected.paymentId} · Razorpay refund {selected.providerRefundId ?? 'Not assigned'}
            </p>
            <p>
              {amount(selected.amount)} INR · {refundLabel(selected.status, selected.lastFailureAt)}
            </p>
            <p className="au-muted">
              Reason {selected.reason ?? 'Not recorded'} · Created {fmt(selected.createdAt)} · Updated{' '}
              {fmt(selected.updatedAt)}
            </p>
            {selected.lastFailureAt && <p>Last provider request or lookup error {fmt(selected.lastFailureAt)}</p>}
            <p className="au-muted">
              Attempts {selected.sendAttempts ?? 0}
              {selected.stoppedAt
                ? ` · Automatic attempts stopped ${fmt(selected.stoppedAt)}`
                : ['requested', 'pending'].includes(selected.status) && ` · Next check ${fmt(selected.nextAttempt)}`}
            </p>
            {selected.lastError && <p role="status">{selected.lastError.message}</p>}
            {(selected.status === 'failed' || selected.stoppedAt || selected.needsAttentionAt) && (
              <>
                <p className="au-muted">
                  Fix the cause first (for example the Razorpay balance or keys), then retry. If it still cannot be sent,
                  refund the payment in the Razorpay Dashboard; this page updates from Razorpay's notification.
                </p>
                <AdminButton
                  disabled={retrying}
                  onClick={async () => {
                    setRetrying(true);
                    setRetryError('');
                    try {
                      await api(`/api/admin/refunds/${encodeURIComponent(selected.orderId)}/retry`, 'POST', {});
                      setSelected(null);
                      reload();
                    } catch (e) {
                      setRetryError(e instanceof Error ? e.message : 'The request failed.');
                    } finally {
                      setRetrying(false);
                    }
                  }}
                >
                  {retrying ? 'Queuing…' : 'Retry refund'}
                </AdminButton>
                {retryError && <p role="alert" className="au-error">{retryError}</p>}
              </>
            )}
            <p className="au-muted">
              Queued refunds await processing. Only a processed server record confirms a refund. For failed or
              unconfirmed outcomes, compare the identifiers with Razorpay and follow the existing reconciliation process
              before taking further action.
            </p>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

function AllowFulfilment({ refundId, amountMinor, done }: { refundId: string; amountMinor: number; done: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="au-actions"
      onSubmit={async event => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          await api(`/api/admin/external-refunds/${encodeURIComponent(refundId)}/allow-fulfilment`, 'POST', { reason });
          done();
        } catch (e) {
          setError(e instanceof Error ? e.message : 'The request failed.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>{amount(amountMinor)} was refunded in Razorpay. For a full refund, cancel the order. For a partial one you may still dispatch it.</p>
      <input aria-label="Reason to dispatch anyway" required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
      <AdminButton type="submit" disabled={busy}>Allow dispatch (partial refunds only)</AdminButton>
      {error && <p role="alert" className="au-error">{error}</p>}
    </form>
  );
}

function ExceptionCard({ item, reload }: { item: Exception; reload: () => void }) {
  const [main] = item.issues;
  const mismatch = item.kind !== 'binding' && item.issues.some(issue => confirmedIssues.has(issue));
  const known = Object.prototype.hasOwnProperty.call(issueTitle, main);
  const title = known ? issueTitle[main] : 'Payment needs a check';
  const advice = item.issues.map(issue => (Object.prototype.hasOwnProperty.call(issueAdvice, issue) ? issueAdvice[issue] : '')).find(Boolean);
  const order = item.orderId ? encodeURIComponent(item.orderId) : '';
  const hasCheckout = !!order && ['payment', 'binding'].includes(item.kind) && !item.issues.includes('missing_binding');
  const ids: [string, string | undefined][] = [
    ['Shop order', item.orderId],
    ['Razorpay order', item.providerOrderId],
    ['Razorpay payment', item.paymentId],
    ['Razorpay refund', item.refundId],
  ];
  const states = [
    item.providerStatus && providerPaymentLabel(item.providerStatus),
    item.orderStatus && `Order ${label(item.orderStatus)}`,
    item.refundStatus && refundLabel(item.refundStatus),
    (item.notices ?? 0) > 1 && `${item.notices} notifications`,
  ].filter(Boolean) as string[];
  return (
    <article className={`au-ex-card ${mismatch ? 'tone-danger' : 'tone-warning'}`} aria-label={title}>
      <header className="au-ex-head">
        <span className="au-ex-icon" aria-hidden="true">
          {mismatch ? <ShieldAlert size={18} /> : item.kind === 'event' ? <Link2Off size={18} /> : <AlertTriangle size={18} />}
        </span>
        <div className="au-ex-heading">
          <h2>{title}</h2>
          <p className="au-muted">
            {item.createdAt ? `First seen ${fmt(item.createdAt)}` : `Updated ${fmt(item.updatedAt)}`}
          </p>
        </div>
        {!!item.amountMinor && <strong className="au-ex-amount au-num">{amount(item.amountMinor)}</strong>}
      </header>

      <ul className="au-ex-issues">
        {item.issues.map(issue => (
          <li key={issue}>
            <StatusBadge tone={confirmedIssues.has(issue) && item.kind !== 'binding' ? 'danger' : 'warning'}>
              {confirmedIssues.has(issue) && item.kind !== 'binding' ? 'Mismatch' : 'Check'}
            </StatusBadge>
            <span>
              {issueDescription(item.kind, issue)}
              {!Object.prototype.hasOwnProperty.call(issueText, issue) && <> <code>{issue}</code></>}
            </span>
          </li>
        ))}
      </ul>
      {advice && (
        <p className="au-ex-advice">
          <strong>What to do:</strong> {advice}
        </p>
      )}
      {item.lastError && <p role="status" className="au-ex-advice">{item.lastError}</p>}
      {item.kind === 'external_refund' && item.refundId && (
        <AllowFulfilment refundId={item.refundId} amountMinor={item.amountMinor ?? 0} done={reload} />
      )}

      <dl className="au-ex-ids">
        {ids.map(([name, value]) => value && (
          <div key={name}>
            <dt>{name}</dt>
            <dd><CopyChip value={value} /></dd>
          </div>
        ))}
      </dl>

      <footer className="au-ex-foot">
        <div className="au-ex-states">
          {states.map(state => <StatusBadge key={state}>{state}</StatusBadge>)}
        </div>
        <div className="au-ex-actions">
          {hasCheckout && <Link className="au-link" to={`/admin/payments?order=${order}`}>View payment</Link>}
          {item.orderFound && order ? (
            <Link className="au-link au-ex-open" to={`/admin/orders?order=${order}`}>
              View order <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ) : (
            <span className="au-muted">No matching order in this shop</span>
          )}
        </div>
      </footer>
    </article>
  );
}

export function AdminPaymentExceptionsPage() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useLoad<{ exceptions: Exception[]; total: number }>(
    `/api/admin/payment-exceptions?page=${page}&limit=20`
  );
  return (
    <div className="au-stack">
      <PageHeading
        title="Payment exceptions"
        description="Payments and refunds that do not line up with an order. Each one says what happened and what to do."
      />
      {error && (
        <Panel>
          <p role="alert" className="au-error">
            {error}{' '}
            <AdminButton size="sm" onClick={reload}>
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}
      {!data && !error && <LoadingSkeleton rows={4} label="Loading exceptions" />}
      {data && !data.exceptions.length && (
        <EmptyState
          icon={<CheckCircle2 size={20} />}
          title="No payment exceptions"
          description="All checked payment and refund records are consistent."
        />
      )}
      {data?.exceptions.map(item => (
        <ExceptionCard
          key={[item.kind, item.orderId, item.providerOrderId, item.paymentId, item.refundId].join('|')}
          item={item}
          reload={reload}
        />
      ))}
      {data && !!data.exceptions.length && (
        <p className="au-muted au-ex-note">
          The shop keeps checking most of these on its own, and they disappear once the records agree.
        </p>
      )}
      {data && <PaginationBar page={page} total={data.total} label="exceptions" onPageChange={setPage} />}
    </div>
  );
}
