import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, ApiError, NetworkError } from '../../services/api';
import { useAuth } from '../account/useAuth';
import { formatPrice } from '../../lib/utils';

import { pay, paymentOperation, PaymentVerificationError, type CheckoutOptions } from './razorpay';
import { refundLabel } from './paymentLabels';
export type Item = { productId:string; sku:string; name:string; quantity:number; unitPriceMinor:number; lineTotalMinor:number };
export type Order = { id:string; status:string; paymentMethod:'cod'|'online'; paymentStatus:string; items:Item[];
  currency:'INR'; shippingAddress:{fullName:string;street:string;city:string;state:string;postalCode:string;phone:string};
  totalMinor:number; createdAt:string; expiresAt:string|null; confirmedAt?:string; processingAt?:string;
  shippedAt?:string; deliveredAt?:string; cancelledAt?:string; returnedAt?:string };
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
  const {data,error,refreshing,reload} = useLoad<{orders:Order[];total:number}>(`/api/orders?page=${page}&limit=20`,true);
  return <section className="space-y-4"><h1 className="text-2xl font-bold">Orders</h1>
    {error && <p role="alert">{data && 'Showing the last loaded orders. '}{error} <button onClick={reload}>Retry</button></p>}
    {!data && !error && <p>Loading orders…</p>}
    {data && <button type="button" aria-disabled={refreshing} onClick={()=>{if(!refreshing)reload();}}>Refresh orders</button>}
    {data && refreshing && <small>Refreshing orders…</small>}
    {!error && !refreshing && data?.orders.length===0 && <p>No orders yet.</p>}
    {data?.orders.map(o=><Link className="block rounded-lg border border-border p-4" key={o.id} to={'/account/orders/'+o.id}>
      {o.items[0]?.name ?? 'Order'} · {amount(o.totalMinor)} · {label(o.status)} · Payment {label(o.paymentStatus)} · {new Date(o.createdAt).toLocaleDateString()}</Link>)}
    {page>1 && <button onClick={()=>setPage(page-1)}>Previous page</button>}
    {data && page*20<data.total && <button onClick={()=>setPage(page+1)}>Next page</button>}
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
    try { await api(path+'/cancel' as `/api/${string}`,'POST',{},AbortSignal.timeout(25000)); }
    catch(e){setFailure(cancellationMessage(e));}finally{lock.current=false;setBusy(false);reload();}
  }
  return <section className="shop-container max-w-2xl space-y-4 py-8">
    <Link to="/account/orders">Order history</Link>
    <h1 className="text-2xl font-bold">{order?.status==='confirmed'?'Order confirmed':'Order details'}</h1>
    {location.state?.storageWarning && <p role="alert">{location.state.storageWarning}</p>}
    {failure && <p role="alert">{failure}</p>}
    {error && <p role="alert">{data && 'Showing the last confirmed order details. '}{error} <button onClick={reload}>Refresh order</button></p>}
    {refreshing && data && <p role="status">Refreshing order…</p>}
    {!order && !error && <p>Loading order…</p>}
    {order && <><p className="break-all">Order {order.id}</p><p>Order status · {label(order.status)}</p>
      <p>Payment · {order.paymentMethod==='online'?'Online':'Historical cash on delivery'} · {label(order.paymentStatus)}</p>
      <p role="status">{paymentStatus(order,payment,verificationPending || launchUnresolved || launchConflict)}</p>
      {order.status==='awaiting_payment' && <div><p>Your reservation expires at {new Date(order.expiresAt!).toLocaleTimeString()}.</p>
        {payment?.enabled && <button aria-disabled={!!error} disabled={busy || verificationPending || launchConflict || ['processing','reconciliation'].includes(payment.status)} onClick={retryPayment}>Pay with Razorpay</button>}
        {payment?.enabled && <p>If you already opened payment, continue in that tab. Cancellation can be unavailable until the shop confirms the outcome or the reservation expires.</p>}
        {verificationPending && <p>Please wait for the order status to update before attempting another payment.</p>}</div>}
      <button type="button" aria-disabled={refreshing || busy} onClick={()=>{if(!refreshing && !busy)reload();}}>Refresh order status</button>
      {(verificationPending || launchUnresolved || payment?.status==='reconciliation' || payment?.refundStatus==='failed') && <p><Link className="underline" to="/contact">Check retailer support availability</Link></p>}
      <ul>{order.items.map(i=><li key={i.productId}>{i.quantity} × {i.name} · {amount(i.lineTotalMinor)}<small className="block text-muted">SKU {i.sku} · {amount(i.unitPriceMinor)} each</small></li>)}</ul>
      <strong>Total {amount(order.totalMinor)}</strong>
      <section aria-label="Delivery address"><h2 className="font-bold">Delivery address</h2><p>{order.shippingAddress.fullName}<br/>{order.shippingAddress.street}<br/>{order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}<br/>{order.shippingAddress.phone}</p></section>
      <section aria-label="Order timeline"><h2 className="font-bold">Order timeline</h2><p>Placed · {new Date(order.createdAt).toLocaleString()}</p>
        {order.confirmedAt && <p>Confirmed · {new Date(order.confirmedAt).toLocaleString()}</p>}
        {order.processingAt && <p>Processing · {new Date(order.processingAt).toLocaleString()}</p>}
        {order.shippedAt && <p>Shipped · {new Date(order.shippedAt).toLocaleString()}</p>}
        {order.deliveredAt && <p>Delivered · {new Date(order.deliveredAt).toLocaleString()}</p>}
        {order.cancelledAt && <p>Cancelled · {new Date(order.cancelledAt).toLocaleString()}</p>}
        {order.returnedAt && <p>Returned · {new Date(order.returnedAt).toLocaleString()}</p>}
        <p>Shipment tracking details are not available.</p></section>
      {['awaiting_payment','confirmed','processing'].includes(order.status) && <div><button aria-disabled={!!error} disabled={busy} onClick={cancel}>Cancel order</button></div>}
    </>}
  </section>;
}
