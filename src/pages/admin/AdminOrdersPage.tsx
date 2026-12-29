import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  History as HistoryIcon,
  MapPin,
  Package,
  Phone,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  UserRound,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { amount, cancellationMessage, itemName, OrderThumb, totalQuantity, useLoad } from '../../features/checkout/Orders';
import { providerPaymentLabel, refundLabel } from '../../features/checkout/paymentLabels';
import {
  AdminButton,
  AdminModal,
  EmptyState,
  Field,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
  type StatusTone,
} from './AdminUi';

const statusTone = (status: string): StatusTone => {
  if (['delivered', 'confirmed', 'received', 'paid', 'cash_collected'].includes(status)) return 'success';
  if (['processing', 'dispatched', 'shipped'].includes(status)) return 'info';
  if (['awaiting_payment', 'pending'].includes(status)) return 'warning';
  if (['cancelled', 'expired', 'failed'].includes(status)) return 'danger';
  return 'neutral';
};

type Line = {productId:string;sku:string;name:string;quantity:number;unitPriceMinor:number;lineTotalMinor:number;imageUrl?:string};
type Order = {id:string;customerId:string;customerEmail:string|null;status:string;paymentMethod:string;paymentStatus:string;currency:string;
  items:Line[];subtotalMinor:number;totalMinor:number;createdAt:string;updatedAt:string;receivedAt?:string;confirmedAt?:string;processingAt?:string;dispatchedAt?:string;shippedAt?:string;deliveredAt?:string;cancelledAt?:string;
  shippingAddress:{fullName:string;phone:string;street:string;city:string;state:string;postalCode:string}};
type Attempt = {_id:string;internalPaymentId:string;amountMinor:number;currency:string;providerStatus:string;status:string;createdAt:string;verifiedAt?:string;failureCode?:string};
type History = {action:string;actorId:string;actorRole:string;previous:string|null;next:string;reason?:string;paymentId?:string;refundId?:string;at:string};
type Details = {order:Order;customer:{id:string;email:string|null};history:History[];payment?:{status:string;provider:string;
  binding?:{providerOrderId?:string;paymentCheckOutcome?:string;lastPaymentCheck?:string;nextPaymentCheck?:string};attempts:Attempt[];
  refund?:{status:string;amount:number;paymentId:string;providerRefundId?:string;createdAt:string;updatedAt:string;lastFailureAt?:string}}};
const label=(value:string)=>value.replace(/_/g,' ');
const time=(value?:string)=>value ? new Date(value).toLocaleString() : 'Not recorded';
const shortTime=(value?:string)=>{
  if (!value) return '';
  const d=new Date(value);
  return `${d.toLocaleDateString(undefined,{month:'short',day:'numeric'})}, ${d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}`;
};
const shortId=(id:string)=>id.length>18 ? `${id.slice(0,8)}…${id.slice(-6)}` : id;
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()??'').join('') || 'C';
const errorText=(error:unknown)=>error instanceof Error ? error.message : 'The request failed.';
const path=(id:string)=>`/api/admin/orders/${encodeURIComponent(id)}` as const;

function CopyChip({ value, display, title }: { value: string; display?: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard API may be unavailable on insecure origins; fail silently.
    }
  }
  return (
    <button
      type="button"
      className={`au-od-copy${copied ? ' copied' : ''}`}
      onClick={() => void copy()}
      title={title ?? `Copy ${value}`}
      aria-label={`Copy ${value}`}
    >
      <span>{copied ? 'Copied' : (display ?? value)}</span>
      {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
    </button>
  );
}

const STEP_ORDER = [
  { key: 'created', label: 'Created' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'received', label: 'Received' },
  { key: 'processing', label: 'Processing' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
] as const;

function stepIndexFor(status: string): number {
  if (status === 'awaiting_payment') return 0;
  const idx = STEP_ORDER.findIndex(step => step.key === status);
  return idx >= 0 ? idx : -1;
}

function eventTone(event: History): 'success' | 'danger' | 'warning' | 'default' {
  const hay = `${event.action} ${event.next}`.toLowerCase();
  if (hay.includes('cancel') || hay.includes('fail') || hay.includes('expire')) return 'danger';
  if (hay.includes('refund') || hay.includes('awaiting') || hay.includes('pending')) return 'warning';
  if (hay.includes('confirm') || hay.includes('deliver') || hay.includes('paid') || hay.includes('verified')) return 'success';
  return 'default';
}
function reconciliationNote(binding:NonNullable<NonNullable<Details['payment']>['binding']>) {
  if (!binding.lastPaymentCheck || !['unresolved','mismatch','error'].includes(binding.paymentCheckOutcome??'')) return null;
  return binding.nextPaymentCheck
    ? `Automatic reconciliation is scheduled to retry. Next check: ${time(binding.nextPaymentCheck)}.`
    : 'Automatic payment checks have exhausted their retry budget. Compare this order with Razorpay and follow the staff reconciliation process.';
}

type FulfilAction = 'received' | 'processing' | 'dispatched' | 'shipped' | 'delivered';
const nextOptionsFor = (status?: string): FulfilAction[] => {
  if (status === 'confirmed') return ['received', 'processing', 'dispatched'];
  if (status === 'received') return ['processing', 'dispatched'];
  if (status === 'processing') return ['dispatched', 'shipped'];
  if (status === 'dispatched') return ['shipped', 'delivered'];
  if (status === 'shipped') return ['delivered'];
  return [];
};

function Detail({id,close,changed}:{id:string;close:()=>void;changed:()=>void}) {
  const {data,error,refreshing,reload}=useLoad<Details>(path(id),true);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState(''),[notice,setNotice]=useState(''),[reason,setReason]=useState('');
  const [targetStatus,setTargetStatus]=useState<FulfilAction | ''>('');
  const [cancelOpen,setCancelOpen]=useState(false);
  const [historyPage,setHistoryPage]=useState(1);
  const {data:historyData,error:historyError,reload:reloadHistory}=useLoad<{history:History[];total:number}>(`${path(id)}/history?page=${historyPage}&limit=20`);
  const lock=useRef(false);
  const order=data?.order,payment=data?.payment;
  const availableNext = nextOptionsFor(order?.status);
  const selectedNext = (availableNext.includes(targetStatus as FulfilAction) ? targetStatus : availableNext[0]) as FulfilAction | undefined;
  const totalItems = order ? order.items.reduce((sum, item) => sum + item.quantity, 0) : 0;
  const reconNote = payment?.binding ? reconciliationNote(payment.binding) : null;
  const activeStepIdx = order ? stepIndexFor(order.status) : -1;
  const isTerminated = order ? ['cancelled', 'expired'].includes(order.status) : false;

  const stepTimestamp = (key: (typeof STEP_ORDER)[number]['key']): string | undefined => {
    if (!order) return undefined;
    if (key === 'created') return order.createdAt;
    return order[`${key}At` as keyof Order] as string | undefined;
  };

  async function mutate(action:FulfilAction | 'cancel') {
    if(lock.current || error)return;
    if(action==='cancel' && (!reason.trim() || !window.confirm('Cancel this order? Paid orders will be queued for a full refund.'))) {
      if(!reason.trim())setFailure('Enter a cancellation reason.'); return;
    }
    lock.current=true;setBusy(true);setFailure('');setNotice('');
    try {
      if(action==='cancel') {
        await api(`${path(id)}/cancel`,'POST',{reason:reason.trim()},AbortSignal.timeout(25000));
        setCancelOpen(false);
        setReason('');
      } else {
        await api(`${path(id)}/status`,'PATCH',{action});
      }
      setNotice(action==='cancel' ? 'Order cancelled. Check the refund status below for paid orders.' : `Order marked ${label(action)}.`);
      setTargetStatus('');
      reload();reloadHistory();changed();
    } catch(e) {setFailure(action==='cancel' ? cancellationMessage(e) : errorText(e));reload();reloadHistory();changed();} finally {lock.current=false;setBusy(false);}
  }
  const cancellable=order && ['awaiting_payment','received','confirmed','processing'].includes(order.status);

  return (
    <AdminModal title={`Order ${shortId(id)}`} onClose={()=>{if(!busy)close();}} wide>
      {error && (
        <div className="au-od-banner danger" role="alert" style={{ marginBottom: 14 }}>
          <div className="au-od-banner-lead">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{data && 'Showing the last confirmed order details. '}{error}</span>
          </div>
          <AdminButton size="sm" onClick={reload}>Retry</AdminButton>
        </div>
      )}

      {!data && !error && <LoadingSkeleton rows={4} label="Loading order details" />}

      {order && (
        <div className="au-od-shell">
          {/* Top KPI Summary Hero */}
          <div className="au-od-hero">
            <div className="au-od-hero-top">
              <div className="au-od-badges">
                <CopyChip value={id} display={id} title="Copy full order ID" />
                <StatusBadge tone={statusTone(order.status)} dot>Order {label(order.status)}</StatusBadge>
                <StatusBadge tone={statusTone(order.paymentStatus)}>Payment {label(order.paymentStatus)}</StatusBadge>
              </div>
              <AdminButton size="sm" onClick={reload} disabled={busy}>
                <RefreshCw size={13} className={refreshing ? 'au-od-spin' : undefined} aria-hidden="true" />
                <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
              </AdminButton>
            </div>
            <div className="au-od-metrics">
              <div className="au-od-metric">
                <span className="au-od-metric-label">Order total</span>
                <span className="au-od-metric-value lg">{amount(order.totalMinor)}</span>
                <span className="au-od-metric-sub">{order.currency}</span>
              </div>
              <div className="au-od-metric">
                <span className="au-od-metric-label">Items</span>
                <span className="au-od-metric-value">{totalItems} {totalItems === 1 ? 'unit' : 'units'}</span>
                <span className="au-od-metric-sub">{order.items.length} line {order.items.length === 1 ? 'item' : 'items'}</span>
              </div>
              <div className="au-od-metric">
                <span className="au-od-metric-label">Payment</span>
                <span className="au-od-metric-value" style={{ textTransform: 'capitalize' }}>{label(order.paymentMethod)}</span>
                <span className="au-od-metric-sub" style={{ textTransform: 'capitalize' }}>{label(order.paymentStatus)}</span>
              </div>
              <div className="au-od-metric">
                <span className="au-od-metric-label">Placed</span>
                <span className="au-od-metric-value" style={{ fontSize: '0.92rem' }}>{shortTime(order.createdAt)}</span>
                <span className="au-od-metric-sub">Updated {shortTime(order.updatedAt)}</span>
              </div>
            </div>
          </div>

          {failure && (
            <div className="au-od-banner danger" role="alert">
              <div className="au-od-banner-lead">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{failure}</span>
              </div>
            </div>
          )}
          {notice && (
            <div className="au-od-banner success" role="status">
              <div className="au-od-banner-lead">
                <Check size={16} aria-hidden="true" />
                <span>{notice}</span>
              </div>
            </div>
          )}

          {/* Fulfilment Progress Stepper + Quick Actions */}
          <section className="au-od-card" aria-label="Fulfilment progress">
            <div className="au-od-card-head">
              <h3 className="au-od-card-title">
                <span className="au-od-card-icon"><Truck size={15} aria-hidden="true" /></span>
                <span>Fulfilment progress</span>
              </h3>
              <span className="au-muted" style={{ fontSize: '12px' }}>
                {isTerminated ? `Closed (${label(order.status)})` : `Step ${Math.max(activeStepIdx + 1, 1)} of ${STEP_ORDER.length}`}
              </span>
            </div>

            <div className="au-od-stepper" role="list">
              {STEP_ORDER.map((step, idx) => {
                const stamp = stepTimestamp(step.key);
                const done = !isTerminated && (idx < activeStepIdx || (order.status === 'delivered' && idx === activeStepIdx));
                const current = !isTerminated && idx === activeStepIdx && order.status !== 'delivered';
                const reachedOnCancel = isTerminated && !!stamp;
                return (
                  <div
                    key={step.key}
                    role="listitem"
                    className={`au-od-step${done || reachedOnCancel ? ' is-done' : ''}${current ? ' is-current' : ''}`}
                  >
                    <div className="au-od-step-dot" aria-hidden="true">
                      {done || reachedOnCancel ? <Check size={13} strokeWidth={2.8} /> : <Clock size={12} />}
                    </div>
                    <span className="au-od-step-label">{step.label}</span>
                    <span className="au-od-step-time">{stamp ? shortTime(stamp) : '—'}</span>
                  </div>
                );
              })}
            </div>

            {isTerminated && (
              <div className="au-od-cancelled-strip">
                <XCircle size={15} aria-hidden="true" />
                <span>
                  Order {label(order.status)}
                  {order.cancelledAt ? ` on ${time(order.cancelledAt)}` : ''}
                </span>
              </div>
            )}

            {(selectedNext || cancellable) && (
              <div className="au-od-action-bar">
                {selectedNext ? (
                  <div className="au-od-action-group">
                    <span className="au-muted" style={{ fontSize: '12.5px', fontWeight: 500 }}>Next step:</span>
                    <select
                      aria-label="Next order status"
                      value={selectedNext}
                      onChange={e=>setTargetStatus(e.target.value as FulfilAction)}
                      disabled={busy || !!error}
                    >
                      {availableNext.map(option=><option key={option} value={option}>{label(option).replace(/\b\w/g,c=>c.toUpperCase())}</option>)}
                    </select>
                    <AdminButton variant="primary" disabled={busy || !!error} onClick={()=>void mutate(selectedNext)}>
                      <span>Update status to {label(selectedNext)}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </AdminButton>
                  </div>
                ) : <span className="au-muted" style={{ fontSize: '12.5px' }}>No further fulfilment transitions available.</span>}
              </div>
            )}

            {cancellable && (
              <div className="au-od-danger-zone">
                <button
                  type="button"
                  className="au-od-danger-toggle"
                  aria-expanded={cancelOpen}
                  onClick={() => setCancelOpen(v => !v)}
                >
                  <span>Cancel order</span>
                  {cancelOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
                </button>
                {cancelOpen && (
                  <div className="au-od-danger-body">
                    {order.status==='awaiting_payment' && (
                      <p className="au-muted" style={{ margin: 0, fontSize: '12.5px' }}>
                        The shop can reject cancellation while a payment launch is outstanding.
                      </p>
                    )}
                    <Field label="Cancellation reason">
                      <textarea
                        maxLength={500}
                        rows={3}
                        placeholder="Provide a reason recorded in the order history…"
                        value={reason}
                        onChange={e=>setReason(e.target.value)}
                      />
                    </Field>
                    <div className="au-actions">
                      <AdminButton variant="danger" disabled={busy || !!error} onClick={()=>void mutate('cancel')}>
                        Confirm cancellation
                      </AdminButton>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Balanced Two-Column Detail Grid */}
          <div className="au-od-grid">
            {/* Left column: Items + Payment */}
            <div className="au-od-col">
              <section className="au-od-card" aria-label="Order items">
                <div className="au-od-card-head">
                  <h3 className="au-od-card-title">
                    <span className="au-od-card-icon"><Package size={15} aria-hidden="true" /></span>
                    <span>Order items</span>
                  </h3>
                  <StatusBadge tone="neutral">{totalItems} {totalItems === 1 ? 'item' : 'items'}</StatusBadge>
                </div>
                <div className="au-od-items">
                  {order.items.map(item => (
                    <div className="au-od-item" key={item.productId}>
                      <OrderThumb item={item} className="au-order-thumb" />
                      <div className="au-od-item-main">
                        <span className="au-od-item-name">{itemName(item)}</span>
                        <div className="au-od-item-meta">
                          <span className="au-od-sku">{item.sku}</span>
                          <span className="au-od-qty">× {item.quantity}</span>
                        </div>
                      </div>
                      <div className="au-od-item-total">
                        <strong>{amount(item.lineTotalMinor)}</strong>
                        <small>{amount(item.unitPriceMinor)} each</small>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="au-od-totals">
                  <div className="au-od-total-row">
                    <span>Subtotal</span>
                    <span>{amount(order.subtotalMinor)}</span>
                  </div>
                  <div className="au-od-total-row grand">
                    <span>Total</span>
                    <span>{amount(order.totalMinor)} {order.currency}</span>
                  </div>
                  <span className="au-od-total-note">Discounts and shipping charges are not stored separately.</span>
                </div>
              </section>

              <section className="au-od-card" aria-label="Payment details">
                <div className="au-od-card-head">
                  <h3 className="au-od-card-title">
                    <span className="au-od-card-icon"><CreditCard size={15} aria-hidden="true" /></span>
                    <span>Payment</span>
                  </h3>
                  <StatusBadge tone={statusTone(order.paymentStatus)}>{label(order.paymentStatus)}</StatusBadge>
                </div>

                <div className="au-od-kv-grid" style={{ marginBottom: payment?.attempts.length || payment?.refund || reconNote ? 12 : 0 }}>
                  <div className="au-od-kv">
                    <small>Method</small>
                    <span style={{ textTransform: 'capitalize', fontWeight: 600 }}>{label(order.paymentMethod)}</span>
                  </div>
                  <div className="au-od-kv">
                    <small>Razorpay order</small>
                    {payment?.binding?.providerOrderId
                      ? <CopyChip value={payment.binding.providerOrderId} display={shortId(payment.binding.providerOrderId)} title="Copy Razorpay order ID" />
                      : <span className="au-muted">{payment ? 'Not recorded' : 'Service disabled'}</span>}
                  </div>
                </div>

                {!payment && (
                  <p className="au-muted" style={{ margin: '8px 0 0', fontSize: '12.5px' }}>
                    Payment details are unavailable while the payment service is disabled.
                  </p>
                )}

                {reconNote && (
                  <div className="au-od-banner warning" style={{ marginBottom: 12 }}>
                    <div className="au-od-banner-lead">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span style={{ fontSize: '12.5px' }}>{reconNote}</span>
                    </div>
                  </div>
                )}

                {payment?.attempts.length ? payment.attempts.map(attempt => (
                  <div className="au-od-subcard" key={attempt._id}>
                    <div className="au-od-subcard-top">
                      <StatusBadge tone={statusTone(attempt.status)}>{label(attempt.status)}</StatusBadge>
                      <strong className="au-num" style={{ fontSize: '14px' }}>{amount(attempt.amountMinor)} {attempt.currency}</strong>
                    </div>
                    <div style={{ fontSize: '12.5px', color: 'var(--au-text)' }}>
                      {providerPaymentLabel(attempt.providerStatus)}
                    </div>
                    <div className="au-od-kv-grid">
                      <div className="au-od-kv">
                        <small>Payment ID</small>
                        <CopyChip value={attempt.internalPaymentId} display={shortId(attempt.internalPaymentId)} title="Copy internal payment ID" />
                      </div>
                      <div className="au-od-kv">
                        <small>Razorpay payment</small>
                        <CopyChip value={attempt._id} display={shortId(attempt._id)} title="Copy Razorpay payment ID" />
                      </div>
                      <div className="au-od-kv">
                        <small>Created</small>
                        <span>{shortTime(attempt.createdAt)}</span>
                      </div>
                      <div className="au-od-kv">
                        <small>Verified</small>
                        <span>{attempt.verifiedAt ? shortTime(attempt.verifiedAt) : 'Not verified'}</span>
                      </div>
                    </div>
                    {attempt.failureCode && (
                      <div className="au-od-banner danger" style={{ padding: '7px 10px', fontSize: '12px' }}>
                        <span>Failure code: <code>{attempt.failureCode}</code></span>
                      </div>
                    )}
                  </div>
                )) : payment && (
                  <p className="au-muted" style={{ margin: '6px 0 0', fontSize: '12.5px' }}>No payment attempts recorded.</p>
                )}

                {payment?.refund && (
                  <div className="au-od-subcard" style={{ marginTop: 10 }}>
                    <div className="au-od-subcard-top">
                      <StatusBadge tone={payment.refund.lastFailureAt ? 'danger' : 'warning'}>
                        {refundLabel(payment.refund.status, payment.refund.lastFailureAt)}
                      </StatusBadge>
                      <strong className="au-num" style={{ fontSize: '14px' }}>Refund {amount(payment.refund.amount)}</strong>
                    </div>
                    <div className="au-od-kv-grid">
                      <div className="au-od-kv">
                        <small>Payment ID</small>
                        <CopyChip value={payment.refund.paymentId} display={shortId(payment.refund.paymentId)} title="Copy payment ID" />
                      </div>
                      <div className="au-od-kv">
                        <small>Razorpay refund</small>
                        {payment.refund.providerRefundId
                          ? <CopyChip value={payment.refund.providerRefundId} display={shortId(payment.refund.providerRefundId)} title="Copy refund ID" />
                          : <span className="au-muted">Not assigned</span>}
                      </div>
                      <div className="au-od-kv">
                        <small>Created</small>
                        <span>{shortTime(payment.refund.createdAt)}</span>
                      </div>
                      <div className="au-od-kv">
                        <small>Updated</small>
                        <span>{shortTime(payment.refund.updatedAt)}</span>
                      </div>
                    </div>
                    {payment.refund.lastFailureAt && (
                      <div className="au-od-banner danger" style={{ padding: '7px 10px', fontSize: '12px' }}>
                        <span>Last provider error: {time(payment.refund.lastFailureAt)}</span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>

            {/* Right column: Customer & Delivery + History Timeline */}
            <div className="au-od-col">
              <section className="au-od-card" aria-label="Customer and delivery">
                <div className="au-od-card-head">
                  <h3 className="au-od-card-title">
                    <span className="au-od-card-icon"><UserRound size={15} aria-hidden="true" /></span>
                    <span>Customer & delivery</span>
                  </h3>
                </div>
                <div className="au-od-customer">
                  <div className="au-od-avatar" aria-hidden="true">{initials(order.shippingAddress.fullName)}</div>
                  <div className="au-od-customer-info">
                    <strong>{order.shippingAddress.fullName}</strong>
                    <small>{data.customer.email ?? 'Email unavailable'}</small>
                  </div>
                </div>
                <div className="au-od-info-list">
                  <div className="au-od-info-row">
                    <MapPin size={15} aria-hidden="true" />
                    <span>
                      {order.shippingAddress.street}<br />
                      {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
                    </span>
                  </div>
                  <div className="au-od-info-row" style={{ alignItems: 'center' }}>
                    <Phone size={15} aria-hidden="true" />
                    <a href={`tel:${order.shippingAddress.phone}`} className="au-link" style={{ flex: 1 }}>
                      {order.shippingAddress.phone}
                    </a>
                    <CopyChip value={order.shippingAddress.phone} display="Copy" title="Copy phone number" />
                  </div>
                  <div className="au-od-info-row" style={{ alignItems: 'center' }}>
                    <UserRound size={15} aria-hidden="true" />
                    <span className="au-muted" style={{ fontSize: '12px' }}>Customer ID</span>
                    <CopyChip value={data.customer.id} display={shortId(data.customer.id)} title="Copy customer ID" />
                  </div>
                </div>
              </section>

              <section className="au-od-card" aria-label="Order history">
                <div className="au-od-card-head">
                  <h3 className="au-od-card-title">
                    <span className="au-od-card-icon"><HistoryIcon size={15} aria-hidden="true" /></span>
                    <span>Order history</span>
                  </h3>
                  {historyData && <StatusBadge tone="neutral">{historyData.total} {historyData.total === 1 ? 'event' : 'events'}</StatusBadge>}
                </div>

                {historyError && (
                  <div className="au-od-banner danger" role="alert" style={{ marginBottom: 10 }}>
                    <span>{historyError}</span>
                    <AdminButton size="sm" onClick={reloadHistory}>Retry</AdminButton>
                  </div>
                )}
                {!historyData && !historyError && <p className="au-muted" style={{ margin: 0 }}>Loading history…</p>}

                {historyData?.history.length ? (
                  <div className="au-od-timeline">
                    {historyData.history.map((event, index) => {
                      const tone = eventTone(event);
                      return (
                        <div className="au-od-event" key={`${event.at}-${index}`}>
                          <div className="au-od-event-rail" aria-hidden="true">
                            <span className={`au-od-event-dot${tone !== 'default' ? ` ${tone}` : ''}`} />
                            <span className="au-od-event-line" />
                          </div>
                          <div className="au-od-event-body">
                            <div className="au-od-event-head">
                              <strong>{label(event.action)}</strong>
                              <span className="au-od-event-time">{shortTime(event.at)}</span>
                            </div>
                            <div className="au-od-event-meta">
                              <span className="au-od-transition">{event.previous ?? '—'} → {event.next}</span>
                              <span>{event.actorRole}</span>
                            </div>
                            {event.reason && <p className="au-od-event-reason">{event.reason}</p>}
                            {(event.paymentId || event.refundId) && (
                              <div className="au-od-event-meta">
                                {event.paymentId && <CopyChip value={event.paymentId} display={`Pay ${shortId(event.paymentId)}`} title="Copy payment ID" />}
                                {event.refundId && <CopyChip value={event.refundId} display={`Refund ${shortId(event.refundId)}`} title="Copy refund ID" />}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : historyData && (
                  <p className="au-muted" style={{ margin: 0, fontSize: '12.5px' }}>No transition history recorded.</p>
                )}

                <p className="au-muted" style={{ margin: '12px 0 0', fontSize: '11.5px' }}>
                  Older orders may have incomplete history.
                </p>

                {historyData && historyData.total > 20 && (
                  <div className="au-pagination" style={{ marginTop: 12 }}>
                    <span>Page {historyPage}</span>
                    <div>
                      <AdminButton size="sm" disabled={historyPage===1} onClick={()=>setHistoryPage(historyPage-1)}>Previous</AdminButton>
                      <AdminButton size="sm" disabled={historyPage*20>=historyData.total} onClick={()=>setHistoryPage(historyPage+1)}>Next</AdminButton>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </AdminModal>
  );
}

export function AdminOrdersPage() {
  const [params,setParams]=useSearchParams();
  const routeSearch=params.get('q') ?? '';
  const routeStatus=params.get('status') ?? '';
  const [search,setSearch]=useState(routeSearch),[query,setQuery]=useState(routeSearch),[status,setStatus]=useState(routeStatus === 'new' ? '' : routeStatus),
    [paymentStatus,setPaymentStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[sort,setSort]=useState('date-desc'),[page,setPage]=useState(1);
  useEffect(()=>{setSearch(routeSearch);setQuery(routeSearch);setPage(1);},[routeSearch]);
  useEffect(()=>{setStatus(routeStatus==='new' ? '' : routeStatus);setPage(1);},[routeStatus]);
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(timer);},[search]);
  const queryParams=new URLSearchParams({page:String(page),limit:'25',sort});
  if(query)queryParams.set('q',query);if(status)queryParams.set('status',status);if(paymentStatus)queryParams.set('paymentStatus',paymentStatus);
  if(from)queryParams.set('from',from);if(to)queryParams.set('to',to);
  const {data,error,reload}=useLoad<{orders:Order[];total:number}>(`/api/admin/orders?${queryParams}`);
  const selected=params.get('order');
  function select(id?:string) {const next=new URLSearchParams(params);id ? next.set('order',id) : next.delete('order');setParams(next);}
  return (
    <div className="au-stack">
      <PageHeading title="Orders" description="Manage customer orders, fulfilment progression, and verified payment activity." />

      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input
            aria-label="Search orders"
            placeholder="Order ID, customer name or email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Order status"
          value={status}
          onChange={e => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All order statuses</option>
          {['awaiting_payment', 'received', 'confirmed', 'processing', 'dispatched', 'shipped', 'delivered', 'cancelled', 'expired', 'returned'].map(value => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
        <select
          aria-label="Payment status"
          value={paymentStatus}
          onChange={e => {
            setPaymentStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All payment statuses</option>
          {['pending', 'paid', 'cash_collected', 'cancelled', 'expired'].map(value => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
        <label className="au-actions" style={{ gap: '6px' }}>
          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>From</span>
          <input
            aria-label="From date (UTC)"
            type="date"
            value={from}
            onChange={e => {
              setFrom(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="au-actions" style={{ gap: '6px' }}>
          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>To</span>
          <input
            aria-label="To date (UTC)"
            type="date"
            value={to}
            onChange={e => {
              setTo(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <select
          aria-label="Sort orders"
          value={sort}
          onChange={e => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="date-desc">Newest first</option>
          <option value="date-asc">Oldest first</option>
          <option value="total-desc">Highest total</option>
          <option value="total-asc">Lowest total</option>
        </select>
      </div>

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

      {!data && !error ? (
        <LoadingSkeleton rows={5} label="Loading orders" />
      ) : data && !data.orders.length ? (
        <EmptyState
          icon={<ShoppingBag size={20} />}
          title="No orders match these filters"
          description="Try clearing your date range, status filter, or search query."
        />
      ) : (
        data && (
          <>
            <div className="au-table-wrap">
              <table className="au-table au-orders-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Product</th>
                    <th>Customer</th>
                    <th>Placed</th>
                    <th>Qty</th>
                    <th>Total</th>
                    <th>Payment</th>
                    <th>Status</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map(order => (
                    <tr key={order.id}>
                      <td data-label="Order" className="au-num">
                        <CopyChip value={order.id} display={`${order.id.slice(0,8)}…`} title={`Copy full order ID ${order.id}`} />
                      </td>
                      <td data-label="Product" className="au-order-product-cell">
                        <div className="au-order-product">
                          <OrderThumb item={order.items[0]} className="au-order-thumb" />
                          <div>
                            <strong title={itemName(order.items[0])}>{itemName(order.items[0])}</strong>
                            <small>{order.items[0]?.sku && `${order.items[0].sku} · `}× {order.items[0]?.quantity ?? 0}</small>
                            {order.items.length > 1 && <small>+{order.items.length - 1} more</small>}
                          </div>
                        </div>
                      </td>
                      <td data-label="Customer">
                        <div>
                          <strong>{order.shippingAddress.fullName}</strong>
                          <small className="block au-muted au-orders-email" title={order.customerEmail ?? undefined}>{order.customerEmail ?? 'Email unavailable'}</small>
                        </div>
                      </td>
                      <td data-label="Placed" className="au-muted" title={time(order.createdAt)}>
                        {shortTime(order.createdAt)}
                      </td>
                      <td data-label="Qty" className="au-num">
                        {totalQuantity(order.items)}
                      </td>
                      <td data-label="Total" className="au-num">
                        <strong>{amount(order.totalMinor)}</strong>
                      </td>
                      <td data-label="Payment">
                        <StatusBadge tone={statusTone(order.paymentStatus)}>
                          {order.paymentMethod} · {label(order.paymentStatus)}
                        </StatusBadge>
                      </td>
                      <td data-label="Status">
                        <StatusBadge tone={statusTone(order.status)} dot>
                          {label(order.status)}
                        </StatusBadge>
                      </td>
                      <td data-label="Details">
                        <AdminButton size="sm" onClick={() => select(order.id)}>
                          View order
                        </AdminButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar total={data.total} page={page} pageSize={25} label="orders" onPageChange={setPage} />
          </>
        )
      )}

      {selected && <Detail key={selected} id={selected} close={() => select()} changed={reload} />}
    </div>
  );
}
