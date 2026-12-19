import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, ShoppingBag } from 'lucide-react';
import { api } from '../../services/api';
import { amount, cancellationMessage, useLoad } from '../../features/checkout/Orders';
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
  if (['delivered', 'confirmed', 'paid', 'cash_collected'].includes(status)) return 'success';
  if (['processing', 'shipped'].includes(status)) return 'info';
  if (['awaiting_payment', 'pending'].includes(status)) return 'warning';
  if (['cancelled', 'expired', 'failed'].includes(status)) return 'danger';
  return 'neutral';
};

type Line = {productId:string;sku:string;name:string;quantity:number;unitPriceMinor:number;lineTotalMinor:number};
type Order = {id:string;customerId:string;customerEmail:string|null;status:string;paymentMethod:string;paymentStatus:string;currency:string;
  items:Line[];subtotalMinor:number;totalMinor:number;createdAt:string;updatedAt:string;confirmedAt?:string;processingAt?:string;shippedAt?:string;deliveredAt?:string;cancelledAt?:string;
  shippingAddress:{fullName:string;phone:string;street:string;city:string;state:string;postalCode:string}};
type Attempt = {_id:string;internalPaymentId:string;amountMinor:number;currency:string;providerStatus:string;status:string;createdAt:string;verifiedAt?:string;failureCode?:string};
type History = {action:string;actorId:string;actorRole:string;previous:string|null;next:string;reason?:string;paymentId?:string;refundId?:string;at:string};
type Details = {order:Order;customer:{id:string;email:string|null};history:History[];payment?:{status:string;provider:string;
  binding?:{providerOrderId?:string;paymentCheckOutcome?:string;lastPaymentCheck?:string;nextPaymentCheck?:string};attempts:Attempt[];
  refund?:{status:string;amount:number;paymentId:string;providerRefundId?:string;createdAt:string;updatedAt:string;lastFailureAt?:string}}};
const label=(value:string)=>value.replace(/_/g,' ');
const time=(value?:string)=>value ? new Date(value).toLocaleString() : 'Not recorded';
const errorText=(error:unknown)=>error instanceof Error ? error.message : 'The request failed.';
const path=(id:string)=>`/api/admin/orders/${encodeURIComponent(id)}` as const;
function reconciliationNote(binding:NonNullable<NonNullable<Details['payment']>['binding']>) {
  if (!binding.lastPaymentCheck || !['unresolved','mismatch','error'].includes(binding.paymentCheckOutcome??'')) return null;
  return binding.nextPaymentCheck
    ? `Automatic reconciliation is scheduled to retry. Next check: ${time(binding.nextPaymentCheck)}.`
    : 'Automatic payment checks have exhausted their retry budget. Compare this order with Razorpay and follow the staff reconciliation process.';
}

function Detail({id,close,changed}:{id:string;close:()=>void;changed:()=>void}) {
  const {data,error,refreshing,reload}=useLoad<Details>(path(id),true);
  const [busy,setBusy]=useState(false),[failure,setFailure]=useState(''),[notice,setNotice]=useState(''),[reason,setReason]=useState('');
  const [historyPage,setHistoryPage]=useState(1);
  const {data:historyData,error:historyError,reload:reloadHistory}=useLoad<{history:History[];total:number}>(`${path(id)}/history?page=${historyPage}&limit=20`);
  const lock=useRef(false);
  const order=data?.order,payment=data?.payment;
  async function mutate(action:'processing'|'shipped'|'delivered'|'cancel') {
    if(lock.current || error)return;
    if(action==='cancel' && (!reason.trim() || !window.confirm('Cancel this order? Paid orders will be queued for a full refund.'))) {
      if(!reason.trim())setFailure('Enter a cancellation reason.'); return;
    }
    lock.current=true;setBusy(true);setFailure('');setNotice('');
    try {
      if(action==='cancel') await api(`${path(id)}/cancel`,'POST',{reason:reason.trim()},AbortSignal.timeout(25000));
      else await api(`${path(id)}/status`,'PATCH',{action});
      setNotice(action==='cancel' ? 'Order cancelled. Check the refund status below for paid orders.' : `Order marked ${action}.`);
      reload();reloadHistory();changed();
    } catch(e) {setFailure(action==='cancel' ? cancellationMessage(e) : errorText(e));reload();reloadHistory();changed();} finally {lock.current=false;setBusy(false);}
  }
  const next=order?.status==='confirmed' ? 'processing' : order?.status==='processing' ? 'shipped' : order?.status==='shipped' ? 'delivered' : null;
  const cancellable=order && ['awaiting_payment','confirmed','processing'].includes(order.status);
  return <AdminModal title={`Order ${id}`} onClose={()=>{if(!busy)close();}} wide>
    {error && <p role="alert">{data && 'Showing the last confirmed order details. '}{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !error && <p role="status">Loading order…</p>}
    {data && refreshing && <p role="status">Refreshing order…</p>}
    {order && <div className="au-stack"><div className="au-actions"><StatusBadge tone={statusTone(order.status)} dot>Order {label(order.status)}</StatusBadge><StatusBadge tone={statusTone(order.paymentStatus)}>Payment {label(order.paymentStatus)}</StatusBadge><AdminButton size="sm" onClick={reload} disabled={busy}>Refresh</AdminButton></div>
      {failure && <p role="alert">{failure}</p>}{notice && <p role="status">{notice}</p>}
      <Panel title="Customer and delivery"><p>{order.shippingAddress.fullName} · {data.customer.email ?? 'Email unavailable'} · Customer {data.customer.id}</p>
        <p>{order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode} · {order.shippingAddress.phone}</p></Panel>
      <Panel title="Order items">{order.items.map(item=><p key={item.productId}>{item.name} · {item.sku} · {item.quantity} × {amount(item.unitPriceMinor)} = {amount(item.lineTotalMinor)}</p>)}
        <p>Subtotal {amount(order.subtotalMinor)}</p><p>Discounts and shipping charges are not stored separately.</p><strong>Total {amount(order.totalMinor)} {order.currency}</strong></Panel>
      <Panel title="Payment"><p>{order.paymentMethod} · {order.paymentStatus}</p>{!payment && <p>Payment details are unavailable while the payment service is disabled.</p>}{payment && <p>Razorpay order {payment.binding?.providerOrderId ?? 'Not recorded'}</p>}
        {payment?.binding && <p>{reconciliationNote(payment.binding)}</p>}
        {payment?.attempts.length ? payment.attempts.map(attempt=><div className="au-panel" key={attempt._id}><p>Payment {attempt.internalPaymentId} · Razorpay {attempt._id}</p>
          <p>{amount(attempt.amountMinor)} {attempt.currency} · {attempt.status} · {providerPaymentLabel(attempt.providerStatus)}</p><p>Created {time(attempt.createdAt)} · Verified {time(attempt.verifiedAt)}{attempt.failureCode && ` · ${attempt.failureCode}`}</p></div>) : payment && <p>No payment attempts recorded.</p>}
        {payment?.refund && <div className="au-panel"><p>Full refund {amount(payment.refund.amount)} · {refundLabel(payment.refund.status,payment.refund.lastFailureAt)}</p><p>Payment {payment.refund.paymentId} · Razorpay refund {payment.refund.providerRefundId ?? 'Not assigned'}</p>
          <p>Created {time(payment.refund.createdAt)} · Updated {time(payment.refund.updatedAt)}{payment.refund.lastFailureAt && ` · Last provider error ${time(payment.refund.lastFailureAt)}`}</p></div>}</Panel>
      <Panel title="Fulfilment"><p>Created {time(order.createdAt)} · Confirmed {time(order.confirmedAt)} · Processing {time(order.processingAt)}</p><p>Shipped {time(order.shippedAt)} · Delivered {time(order.deliveredAt)} · Cancelled {time(order.cancelledAt)}</p>
        {next && <AdminButton variant="primary" disabled={busy || !!error} onClick={()=>void mutate(next)}>Mark {next}</AdminButton>}
        {cancellable && <div className="au-stack">
          {order.status==='awaiting_payment' && <p>The shop can reject cancellation while a payment launch is outstanding.</p>}
          <Field label="Cancellation reason"><textarea maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></Field><AdminButton variant="danger" disabled={busy || !!error} onClick={()=>void mutate('cancel')}>Cancel order</AdminButton></div>}</Panel>
      <Panel title="Order history"><p>Older orders may have incomplete history.</p>{historyError && <p role="alert">{historyError} <AdminButton onClick={reloadHistory}>Retry</AdminButton></p>}{!historyData && !historyError && <p>Loading history…</p>}{historyData?.history.length ? historyData.history.map((event,index)=><div className="au-activity" key={`${event.at}-${index}`}><div><strong>{label(event.action)}</strong><small>{event.previous ?? '—'} → {event.next} · {event.actorRole} {event.actorId}<br/>{event.reason && <>{event.reason}<br/></>}{event.paymentId && <>Payment {event.paymentId}<br/></>}{event.refundId && <>Refund {event.refundId}<br/></>}{time(event.at)}</small></div></div>) : historyData && <p>No transition history recorded.</p>}
      {historyData && <div className="au-pagination"><span>{historyData.total} events · Page {historyPage}</span><div><AdminButton disabled={historyPage===1} onClick={()=>setHistoryPage(historyPage-1)}>Previous</AdminButton><AdminButton disabled={historyPage*20>=historyData.total} onClick={()=>setHistoryPage(historyPage+1)}>Next</AdminButton></div></div>}</Panel>
    </div>}
  </AdminModal>;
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
          {['awaiting_payment', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'expired', 'returned'].map(value => (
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
              <table className="au-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Placed</th>
                    <th>Items</th>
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
                        <strong>{order.id}</strong>
                      </td>
                      <td data-label="Customer">
                        <strong>{order.shippingAddress.fullName}</strong>
                        <small className="block au-muted">{order.customerEmail ?? 'Email unavailable'}</small>
                      </td>
                      <td data-label="Placed" className="au-muted">
                        {time(order.createdAt)}
                      </td>
                      <td data-label="Items" className="au-num">
                        {order.items.reduce((sum, item) => sum + item.quantity, 0)}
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
