import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../account/useAuth';
import { formatPrice } from '../../lib/utils';

import { pay, type CheckoutOptions } from './razorpay';
export type Item = { productId:string; name:string; quantity:number; lineTotalMinor:number };
export type Order = { id:string; status:string; paymentMethod:'cod'|'online'; paymentStatus:string; items:Item[];
  totalMinor:number; createdAt:string; expiresAt:string|null };
export const amount = (minor:number) => formatPrice(minor/100);
export const message = (e:unknown) => e instanceof Error ? e.message : 'Could not load this order.';
export function useLoad<T>(path: `/api/${string}`) {
  const owner = useAuth().user?.id;
  const key = owner + path;
  const [attempt,setAttempt] = useState(0);
  const [state,setState] = useState<{ key:string; data?:T; error?:string }>();
  useEffect(() => {
    let active = true;
    setState({key});
    api<T>(path).then(data => { if(active)setState({key,data}); })
      .catch(e => { if(active)setState({key,error:message(e)}); });
    return () => { active=false; };
  },[key,path,attempt]);
  return { ...(state?.key===key ? state : {}), reload:useCallback(() => setAttempt(n => n+1),[]) };
}
const label = (state:string) => state.replace(/_/g,' ');
export function AccountOrders() {
  const [page,setPage] = useState(1);
  const {data,error,reload} = useLoad<{orders:Order[];total:number}>(`/api/orders?page=${page}&limit=20`);
  return <section className="space-y-4"><h1 className="text-2xl font-bold">Orders</h1>
    {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
    {!data && !error && <p>Loading orders…</p>}
    {data?.orders.length===0 && <p>No orders yet.</p>}
    {data?.orders.map(o=><Link className="block rounded-lg border border-border p-4" key={o.id} to={'/account/orders/'+o.id}>
      {o.items[0].name} · {amount(o.totalMinor)} · {label(o.status)}</Link>)}
    {page>1 && <button onClick={()=>setPage(page-1)}>Previous page</button>}
    {data && page*20<data.total && <button onClick={()=>setPage(page+1)}>Next page</button>}
  </section>;
}
export function AccountOrderDetail() {
  const {id,orderId} = useParams();
  const path = `/api/orders/${encodeURIComponent(id??orderId??'')}` as const;
  const { data,error,reload } = useLoad<{order:Order;payment?:{enabled:boolean;status:string;refundStatus?:string}}>(path);
  const location=useLocation();
  const lock=useRef(false);
  const [busy,setBusy] = useState(false), [failure,setFailure] = useState<string>(location.state?.notice ?? '');
  const order = data?.order;
  const payment=data?.payment;
  useEffect(()=>{
    if (!payment || busy || !(order?.status==='awaiting_payment' || ['requested','pending'].includes(payment.refundStatus??''))) return;
    const timer=setTimeout(reload,5000);
    return ()=>clearTimeout(timer);
  },[data,busy,reload,order?.status,payment]);
  async function retryPayment() {
    if(lock.current || !order)return;
    lock.current=true;setBusy(true);setFailure('');
    try { const options=await api<CheckoutOptions>(path+'/payment' as `/api/${string}`,'POST',{});
      await pay(order.id,options);
    } catch(e){setFailure(message(e));}finally{lock.current=false;setBusy(false);reload();}
  }
  async function cancel() {
    setBusy(true);setFailure('');
    try { await api(path+'/cancel' as `/api/${string}`,'POST',{});reload(); }
    catch(e){setFailure(message(e));reload();}finally{setBusy(false);}
  }
  return <section className="shop-container max-w-2xl space-y-4 py-8">
    <Link to="/account/orders">Order history</Link>
    <h1 className="text-2xl font-bold">{order?.status==='confirmed'?'Order confirmed':'Order details'}</h1>
    {(error||failure) && <p role="alert">{error||failure} <button onClick={reload}>Refresh order</button></p>}
    {!order && !error && <p>Loading order…</p>}
    {order && <><p className="break-all">Order {order.id}</p><p>Order status · {label(order.status)}</p>
      <p>Payment · {order.paymentMethod==='online'?'Online':'Historical cash on delivery'} · {label(order.paymentStatus)}</p>
      {payment && <p role="status">{payment.refundStatus ? ({requested:'Refund pending',pending:'Refund pending',processed:'Refunded',failed:'Refund failed · contact support'}[payment.refundStatus]) :
        payment.status==='reconciliation' ? 'Payment requires reconciliation · contact support' : order.status==='expired' ? 'Payment expired' :
        order.paymentStatus==='paid' ? 'Payment successful' : ({failed:'Payment failed',processing:'Payment processing',pending:'Payment pending'}[payment.status])}</p>}
      {order.status==='awaiting_payment' && <div><p>Your reservation expires at {new Date(order.expiresAt!).toLocaleTimeString()}.</p>
        {payment?.enabled && <button disabled={busy || payment.status==='processing'} onClick={retryPayment}>Pay with Razorpay</button>}</div>}
      <ul>{order.items.map(i=><li key={i.productId}>{i.quantity} × {i.name} · {amount(i.lineTotalMinor)}</li>)}</ul>
      <strong>Total {amount(order.totalMinor)}</strong>
      {['awaiting_payment','confirmed','processing'].includes(order.status) && <div><button disabled={busy} onClick={cancel}>Cancel order</button></div>}
    </>}
  </section>;
}
