import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, NetworkError } from '../../services/api';
import { useAuth } from '../account/useAuth';
import { formatPrice } from '../../lib/utils';

import { pay, paymentOperation, PaymentVerificationError, type CheckoutOptions } from './razorpay';
import { refundLabel } from './paymentLabels';
import { AccountError, AccountSkeleton, AccountStatus, buttonClass, EmptyAccountState, panelClass, secondaryClass } from '../account/AccountUi';
import { formatDate } from '../../lib/utils';
import { ArrowLeft, ArrowRight, CheckCircle2, Clock, CreditCard, MapPin, Package, RefreshCw, ShoppingBag, XCircle } from 'lucide-react';
import { useCart } from '../cart/useCart';
import { ProductImage } from '../../components/common/ProductImage';
export type Item = { productId:string; sku:string; name:string; quantity:number; unitPriceMinor:number; lineTotalMinor:number; imageUrl?:string };
export type Order = { id:string; status:string; paymentMethod:'cod'|'online'; paymentStatus:string; items:Item[];
  currency:'INR'; shippingAddress:{fullName:string;street:string;city:string;state:string;postalCode:string;phone:string};
  totalMinor:number; createdAt:string; expiresAt:string|null; receivedAt?:string; confirmedAt?:string; processingAt?:string; dispatchedAt?:string;
  shippedAt?:string; deliveredAt?:string; cancelledAt?:string; returnedAt?:string };
export const itemName = (item?:Item) => item?.name || 'Product details unavailable';
export const totalQuantity = (items:Item[]) => items.reduce((sum,item) => sum + item.quantity, 0);
export function OrderThumb({item,className}:{item?:Item;className:string}) {
  return <span className={className}><ProductImage src={item?.imageUrl} alt={itemName(item)} loading="lazy" decoding="async" className="h-full w-full object-contain" fallback={<Package className="w-5 h-5" aria-hidden="true" />} /></span>;
}
export const amount = (minor:number) => formatPrice(minor/100);
export const message = (e:unknown) => e instanceof Error ? e.message : 'Could not load this order.';
type ReadFailure = { message:string; transient:boolean };
function readFailure(error:unknown):ReadFailure {
  if (error instanceof ApiError) {
    if (error.status===404) return {message:'This record could not be found.',transient:false};
    if (error.status===403) return {message:'You do not have permission to view this record.',transient:false};
    if (error.status===401) return {message:'Sign in again to view this record.',transient:false};
    return {message:error.message,transient:error.status===429 || error.status>=500};
  }
  return {message:message(error),transient:error instanceof NetworkError};
}
export function useLoad<T>(path: `/api/${string}`, keepData=false) {
  const owner = useAuth().user?.id;
  const key = owner + path;
  const [attempt,setAttempt] = useState(0);
  const [state,setState] = useState<{ key:string; data?:T; error?:string; refreshing?:boolean; failures?:number; transient?:boolean }>();
  useEffect(() => {
    let active=true;
    const request = new AbortController();
    const deadline = setTimeout(()=>request.abort('timeout'),20000);
    setState(previous=>({...(keepData && previous?.key===key ? previous : {}),key,refreshing:true}));
    api<T>(path,'GET',undefined,request.signal).then(data => {
      if (active && !request.signal.aborted) setState({key,data});
    }).catch(error => {
      if (!active || request.signal.aborted && request.signal.reason!=='timeout') return;
      const failure=readFailure(error);
      setState(previous=>({key,error:failure.message,transient:failure.transient,
        failures:previous?.key===key ? (previous.failures??0)+1 : 1,
        data:keepData && failure.transient && previous?.key===key ? previous.data : undefined}));
    }).finally(()=>clearTimeout(deadline));
    return () => { active=false; clearTimeout(deadline); request.abort(); };
  },[key,path,attempt,keepData]);
  return { ...(state?.key===key ? state : {}), reload:useCallback(() => setAttempt(n => n+1),[]) };
}
const label = (state:string) => state.replace(/_/g,' ');
export function cancellationMessage(error:unknown) {
  if (error instanceof ApiError && error.status===409 && error.message.startsWith('Payment may still be in progress.'))
    return 'Cancellation is unavailable while payment may still be processing. Check the refreshed order. If it is still unpaid, wait for the reservation to expire.';
  if (error instanceof NetworkError || error instanceof ApiError && error.status>=500)
    return 'Cancellation could not be confirmed. Check the refreshed order before trying again.';
  return message(error);
}
type PaymentSummary = {enabled:boolean;status:string;refundStatus?:string};
function paymentStatus(order:Order, payment?:PaymentSummary, unresolved=false) {
  if (payment?.refundStatus) return refundLabel(payment.refundStatus);
  if (payment?.status==='reconciliation') return 'Payment requires reconciliation. Do not pay again.';
  if (order.paymentStatus==='paid') return 'Payment successful';
  if (order.paymentStatus==='cash_collected') return 'Payment collected on delivery';
  if (order.status==='expired') return 'Payment expired';
  if (order.status==='cancelled') return 'Payment cancelled';
  if (unresolved) return 'Payment status unresolved';
  if (payment?.status==='processing') return 'Payment processing · capture not confirmed';
  if (payment?.status==='failed') return 'Payment failed';
  return 'Awaiting payment';
}
export function AccountOrders() {
  const [page,setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const {data,error,refreshing,reload} = useLoad<{orders:Order[];total:number}>(`/api/orders?page=${page}&limit=20`,true);
  const orders = data?.orders ?? [];
  const statuses = Array.from(new Set(orders.map(o => o.status)));
  const visible = statusFilter === 'all' ? orders : orders.filter(o => o.status === statusFilter);
  return <section className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-main dark:text-main">Orders</h1><p className="text-xs sm:text-sm text-muted mt-0.5">Track your order status, payment confirmation, and delivery details.</p></div>{data && <button type="button" aria-disabled={refreshing} onClick={()=>{if(!refreshing)reload();}} className={secondaryClass}><RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /><span>{refreshing ? 'Refreshing orders…' : 'Refresh orders'}</span></button>}</div>
    {error && <AccountError message={`${data ? 'Showing the last loaded orders. ' : ''}${error}`} retry={reload} />}
    {!data && !error && <AccountSkeleton label="Loading orders" />}
    {data && orders.length > 0 && statuses.length > 1 && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter orders by status"><button type="button" onClick={() => setStatusFilter('all')} aria-pressed={statusFilter === 'all'} className={`px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${statusFilter === 'all' ? 'border-primary bg-primary text-on-primary shadow-xs' : 'border-border bg-surface text-main hover:border-primary/60 dark:bg-surface dark:text-main'}`}>All ({orders.length})</button>{statuses.map(s => <button key={s} type="button" onClick={() => setStatusFilter(s)} aria-pressed={statusFilter === s} className={`px-3 py-1.5 rounded-full border text-xs font-semibold capitalize transition-colors ${statusFilter === s ? 'border-primary bg-primary text-on-primary shadow-xs' : 'border-border bg-surface text-main hover:border-primary/60 dark:bg-surface dark:text-main'}`}>{label(s)}</button>)}</div>}
    {data && refreshing && <small>Refreshing orders…</small>}
    {!error && !refreshing && data?.orders.length===0 && <EmptyAccountState icon={<Package className="w-5 h-5" />} title="No orders yet" description="When you place an order, it will appear here with payment and delivery tracking details." to="/shop" action="Browse Products" />}
    {visible.length > 0 && <div className="space-y-3.5">{visible.map(o => { const first = o.items[0]; const more = o.items.length - 1; return <Link className={`${panelClass} block hover:border-primary/60 hover:shadow-sm transition-all`} key={o.id} to={'/account/orders/' + o.id}>
      <div className="flex flex-wrap items-start justify-between gap-3"><p className="min-w-0 text-xs text-muted"><span className="font-mono break-all">Order #{o.id}</span> · {formatDate(o.createdAt)}</p><AccountStatus status={o.status} /></div>
      <div className="mt-3 flex items-start gap-3">
        <OrderThumb item={first} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-surface-soft/70 p-1 flex items-center justify-center dark:border-border dark:bg-surface-elevated" />
        <div className="min-w-0 flex-1">
          <p className="text-sm sm:text-base font-bold text-main dark:text-main line-clamp-2 break-words" title={itemName(first)}>{itemName(first)}</p>
          <p className="mt-0.5 text-[11px] text-muted font-mono break-all">{first?.sku && `SKU ${first.sku} · `}Qty {first?.quantity ?? 0}</p>
          {more > 0 && <p className="mt-1 text-xs font-semibold text-muted">+{more} more {more === 1 ? 'item' : 'items'} · {totalQuantity(o.items)} units in total</p>}
        </div>
      </div>
      <div className="mt-4 pt-3 border-t border-border/70 dark:border-border flex flex-wrap items-center justify-between gap-3 text-xs"><div className="flex flex-wrap items-center gap-x-4 gap-y-1"><span><span className="text-muted">Total: </span><strong className="font-sans text-sm text-main dark:text-main price">{amount(o.totalMinor)}</strong></span><span><span className="text-muted">Payment: </span><span className="font-semibold capitalize text-main dark:text-main">{label(o.paymentStatus)}</span></span></div><span className="inline-flex items-center gap-1 font-semibold text-accent dark:text-primary"><span>View details</span><ArrowRight className="w-3.5 h-3.5" aria-hidden="true" /></span></div>
    </Link>; })}</div>}

    {(page > 1 || (data && page * 20 < data.total)) && <div className="flex items-center justify-between gap-3 pt-2"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={secondaryClass}>Previous page</button><span className="text-xs text-muted">Page {page}</span><button type="button" disabled={!data || page * 20 >= data.total} onClick={() => setPage(page + 1)} className={secondaryClass}>Next page</button></div>}

  </section>;
}
export function AccountOrderDetail() {
  const {id,orderId} = useParams();
  const orderKey = id??orderId??'';
  return <OrderDetail key={orderKey} orderKey={orderKey}/>;
}
function OrderDetail({orderKey}:{orderKey:string}) {
  const path = `/api/orders/${encodeURIComponent(orderKey)}` as const;
  const { data,error,refreshing,failures,transient,reload } = useLoad<{order:Order;payment?:PaymentSummary}>(path,true);
  const location=useLocation();
  const lock=useRef(false);
  const [busy,setBusy] = useState(false), [failure,setFailure] = useState<string>(location.state?.notice ?? '');
  const [verificationPending,setVerificationPending] = useState(location.state?.verificationPending===true);
  const [launchConflict,setLaunchConflict] = useState(false);
  const [launchUnresolved,setLaunchUnresolved] = useState(location.state?.setupUnresolved===true);
  const polls=useRef(0);
  const cart = useCart();
  const navigate = useNavigate();
  const order = data?.order;
  const payment=data?.payment;
  useEffect(()=>{polls.current=0;},[order?.status,payment?.refundStatus]);
  useEffect(()=>{
    if (verificationPending && (order?.paymentStatus==='paid' || order?.status==='cancelled' || order?.status==='expired')) {
      setVerificationPending(false);setFailure('');
    }
  },[verificationPending,order?.paymentStatus,order?.status]);
  useEffect(()=>{
    const awaitingPayment=order?.status==='awaiting_payment';
    const refundPending=['requested','pending'].includes(payment?.refundStatus??'');
    if (busy || refreshing || (!awaitingPayment && !refundPending) || (error && !transient)) return;
    const expired=order?.expiresAt && Date.parse(order.expiresAt)<Date.now();
    const base=refundPending || expired ? 15000 : 5000;
    const interval=Math.min(60000,base*2**Math.min(Math.max(failures??0,Math.floor(polls.current/6)),4));
    let timer:ReturnType<typeof setTimeout>|undefined;
    function schedule() {
      clearTimeout(timer);
      if (document.visibilityState==='visible') timer=setTimeout(()=>{polls.current++;reload();},interval);
    }
    schedule();
    document.addEventListener('visibilitychange',schedule);
    return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',schedule);};
  },[busy,refreshing,reload,order?.status,order?.expiresAt,payment?.refundStatus,error,transient,failures]);
  async function retryPayment() {
    if(lock.current || !order || verificationPending || launchConflict || error)return;
    lock.current=true;setBusy(true);setFailure('');
    try { const options=await api<CheckoutOptions>(path+'/payment' as `/api/${string}`,'POST',{operationId:paymentOperation(order.id)},AbortSignal.timeout(25000));
      setLaunchUnresolved(false);
      await pay(order.id,options);
    } catch(e){
      if (e instanceof PaymentVerificationError) setVerificationPending(true);
      if (e instanceof ApiError && e.status===409 && e.message.startsWith('A payment window was already requested.')) {
        setLaunchConflict(true);
        setFailure('The shop already has a payment launch for this order. Another tab or session cannot start a competing payment. Use the original tab or wait for the updated order status.');
      } else if (e instanceof NetworkError || e instanceof ApiError && e.status>=500) {
        setLaunchUnresolved(true);
        setFailure('Payment setup is unresolved. Check the refreshed order before retrying in this tab with the same payment reference.');
      } else setFailure(message(e));
    }finally{lock.current=false;setBusy(false);reload();}
  }
  async function cancel() {
    if(lock.current || error)return;
    lock.current=true;setBusy(true);setFailure('');
    try { await api(path+'/cancel' as `/api/${string}`,'POST',{},AbortSignal.timeout(25000)); cart.refresh(); }
    catch(e){setFailure(cancellationMessage(e));}finally{lock.current=false;setBusy(false);reload();}
  }
  async function reorder() {
    if (lock.current || !order) return;
    lock.current = true; setBusy(true); setFailure('');
    let added = 0;
    const failed: string[] = [];
    try {
      for (const item of order.items) {
        try {
          await api('/api/cart/items', 'POST', { productId: item.productId, quantity: item.quantity }, AbortSignal.timeout(25000));
          added++;
        } catch {
          failed.push(item.name);
        }
      }
      cart.refresh();
      if (added > 0 && failed.length === 0) navigate('/cart');
      else if (added > 0) setFailure(`Added ${added} item(s) to cart. Unavailable: ${failed.join(', ')}.`);
      else setFailure('None of the items from this order could be added back to your cart.');
    } finally { lock.current = false; setBusy(false); }
  }
  const isConfirmed = order?.status === 'confirmed' || order?.paymentStatus === 'paid';
  const isCancelledOrExpired = order?.status === 'cancelled' || order?.status === 'expired';
  const timelineEvents = order ? [
    { label: 'Placed', time: order.createdAt },
    ...(order.confirmedAt ? [{ label: 'Confirmed', time: order.confirmedAt }] : []),
    ...(order.receivedAt ? [{ label: 'Received', time: order.receivedAt }] : []),
    ...(order.processingAt ? [{ label: 'Processing', time: order.processingAt }] : []),
    ...(order.dispatchedAt ? [{ label: 'Dispatched', time: order.dispatchedAt }] : []),
    ...(order.shippedAt ? [{ label: 'Shipped', time: order.shippedAt }] : []),
    ...(order.deliveredAt ? [{ label: 'Delivered', time: order.deliveredAt }] : []),
    ...(order.cancelledAt ? [{ label: 'Cancelled', time: order.cancelledAt }] : []),
    ...(order.returnedAt ? [{ label: 'Returned', time: order.returnedAt }] : []),
  ] : [];
  return <section className="shop-container max-w-5xl space-y-6 py-6 sm:py-8">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link to="/account/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-accent dark:hover:text-primary"><ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /><span>Order history</span></Link>
      {order && <button type="button" aria-disabled={refreshing || busy} onClick={()=>{if(!refreshing && !busy)reload();}} className={secondaryClass}><RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /><span>Refresh order status</span></button>}
    </div>
    {location.state?.storageWarning && <p role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs sm:text-sm text-warning-ink font-medium">{location.state.storageWarning}</p>}
    {failure && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs sm:text-sm text-danger-ink font-medium">{failure}</p>}
    {error && <AccountError message={`${data ? 'Showing the last confirmed order details. ' : ''}${error}`} retry={reload} />}
    {refreshing && data && <p role="status" className="text-xs text-muted">Refreshing order…</p>}
    {!order && !error && <AccountSkeleton label="Loading order" />}
    {order && <>
      <div className={`${panelClass} flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
        <div className="flex items-start gap-4">
          <span className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${isConfirmed ? 'bg-success/10 text-success-ink border border-success/40' : isCancelledOrExpired ? 'bg-danger/10 text-danger-ink border border-danger/40' : 'bg-brand-tint text-accent border border-primary/40 dark:bg-primary/15 dark:text-primary'}`}>
            {isConfirmed ? <CheckCircle2 className="w-6 h-6" aria-hidden="true" /> : isCancelledOrExpired ? <XCircle className="w-6 h-6" aria-hidden="true" /> : <Clock className="w-6 h-6" aria-hidden="true" />}
          </span>
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-main dark:text-main">{order.status==='confirmed'?'Order confirmed':'Order details'}</h1>
            <p className="text-xs text-muted font-mono break-all">Order #{order.id}</p>
            <p role="status" className={`text-xs sm:text-sm font-semibold ${isConfirmed ? 'text-success-ink' : 'text-main dark:text-main'}`}>{paymentStatus(order,payment,verificationPending || launchUnresolved || launchConflict)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <AccountStatus status={order.status} />
          <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-soft px-2.5 py-0.5 text-[11px] font-semibold capitalize text-main dark:bg-surface-elevated dark:text-main"><CreditCard className="w-3 h-3 text-muted" aria-hidden="true" />{order.paymentMethod==='online'?'Online':'Cash on delivery'} · {label(order.paymentStatus)}</span>
        </div>
      </div>

      {order.status==='awaiting_payment' && <div className={`${panelClass} border-primary/40 bg-brand-tint/40 dark:bg-primary/10 space-y-3`}>
        <p className="text-xs sm:text-sm font-medium text-main dark:text-main inline-flex items-center gap-2"><Clock className="w-4 h-4 text-accent dark:text-primary shrink-0" aria-hidden="true" /><span>Your reservation expires at {new Date(order.expiresAt!).toLocaleTimeString()}.</span></p>
        {payment?.enabled && <div className="flex flex-wrap items-center gap-3"><button aria-disabled={!!error} disabled={busy || verificationPending || launchConflict || ['processing','reconciliation'].includes(payment.status)} onClick={retryPayment} className={buttonClass}>Pay with Razorpay</button></div>}
        {payment?.enabled && <p className="text-xs text-muted">If you already opened payment, continue in that tab. Cancellation can be unavailable until the shop confirms the outcome or the reservation expires.</p>}
        {verificationPending && <p className="text-xs font-medium text-warning-ink">Please wait for the order status to update before attempting another payment.</p>}
      </div>}

      {(verificationPending || launchUnresolved || payment?.status==='reconciliation' || payment?.refundStatus==='failed') && <p className="text-xs"><Link className="font-semibold text-accent dark:text-primary underline" to="/contact">Check retailer support availability</Link></p>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          <section className={panelClass} aria-label="Purchased products">
            <h2 className="text-base font-bold text-main dark:text-main pb-3 border-b border-border dark:border-border mb-3">Purchased Products ({order.items.length})</h2>
            <ul className="divide-y divide-border/70 dark:divide-border">{order.items.map(i => {
              return <li key={i.productId} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                <OrderThumb item={i} className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-surface-soft/70 p-1 flex items-center justify-center dark:border-border dark:bg-surface-elevated" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold text-main dark:text-main">{itemName(i)}</p>
                  <p className="text-[11px] text-muted mt-0.5 font-mono">{i.sku && `SKU ${i.sku} · `}{i.quantity} × {amount(i.unitPriceMinor)}</p>
                </div>
                <span className="shrink-0 text-sm font-bold font-sans text-main dark:text-main price">{amount(i.lineTotalMinor)}</span>
              </li>;
            })}</ul>
            <div className="mt-4 pt-3 border-t border-border dark:border-border flex items-baseline justify-between">
              <span className="text-sm font-bold text-main dark:text-main">Total</span>
              <strong className="text-lg sm:text-xl font-bold font-sans text-main dark:text-main price">{amount(order.totalMinor)}</strong>
            </div>
          </section>

          <section aria-label="Order timeline" className={panelClass}>
            <h2 className="text-base font-bold text-main dark:text-main pb-3 border-b border-border dark:border-border mb-3">Order timeline</h2>
            <ol className="space-y-2.5 text-xs">{timelineEvents.map(ev => <li key={ev.label} className="flex items-center justify-between gap-3"><span className="inline-flex items-center gap-2 font-semibold text-main dark:text-main"><span className="w-2 h-2 rounded-full bg-primary shrink-0" />{ev.label}</span><span className="text-muted font-mono">{new Date(ev.time).toLocaleString()}</span></li>)}</ol>
            <p className="mt-4 pt-3 border-t border-border/60 dark:border-border text-xs text-muted">Shipment tracking details are not available.</p>
          </section>
        </div>

        <aside className="lg:col-span-5 space-y-5">
          <section aria-label="Delivery address" className={panelClass}>
            <h2 className="text-base font-bold text-main dark:text-main pb-3 border-b border-border dark:border-border mb-3 inline-flex items-center gap-2 w-full"><MapPin className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" /><span>Delivery address</span></h2>
            <p className="text-xs sm:text-sm text-muted leading-relaxed"><strong className="text-main dark:text-main block mb-1">{order.shippingAddress.fullName}</strong>{order.shippingAddress.street}<br/>{order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}<br/>{order.shippingAddress.phone}</p>
          </section>

          <section className={`${panelClass} space-y-3`}>
            {order.status === 'cancelled' && <button type="button" disabled={busy} onClick={reorder} className={`${buttonClass} w-full`}><RefreshCw className="w-4 h-4" aria-hidden="true" /><span>{busy ? 'Adding to cart…' : 'Reorder'}</span></button>}
            <Link to="/account/orders" className={`${buttonClass} w-full`}><Package className="w-4 h-4" aria-hidden="true" /><span>View My Orders</span></Link>
            <Link to="/shop" className={`${secondaryClass} w-full`}><ShoppingBag className="w-4 h-4" aria-hidden="true" /><span>Continue Shopping</span></Link>
            {['awaiting_payment','received','confirmed','processing'].includes(order.status) && <button type="button" aria-disabled={!!error} disabled={busy} onClick={cancel} className="w-full min-h-10 rounded-xl border border-danger/40 bg-danger/10 px-4 py-2 text-xs font-semibold text-danger-ink hover:bg-danger/15 disabled:opacity-50 transition-colors">Cancel order</button>}
          </section>
        </aside>
      </div>
    </>}
  </section>;
}
