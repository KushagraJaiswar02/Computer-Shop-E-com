import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../services/api';
import { validateAddress } from '../../services/account/validation';
import { useAuth } from '../account/useAuth';
import { useCart } from '../cart/useCart';
import { amount, message, useLoad, type Item, type Order } from './Orders';

import { pay, type CheckoutOptions } from './razorpay';

type Preview = { paymentEnabled:boolean; items:Item[]; issues:{productId:string;reason:string}[]; changedPrices:string[];
  totalMinor:number; quoteFingerprint:string; canCheckout:boolean };
const fields = {fullName:'Full name',street:'Street address',city:'City',state:'State',postalCode:'Postal code',phone:'Phone number'};
type Address = Record<keyof typeof fields,string>;
type Submission = { shippingAddress:Address; paymentMethod:'online'; quoteFingerprint:string; checkoutRequestId:string };
const emptyAddress: Address = {fullName:'',street:'',city:'',state:'',postalCode:'',phone:''};

export function CheckoutPage() {
  const owner = useAuth().user!.id;
  return <CheckoutForm key={owner} owner={owner}/>;
}
function CheckoutForm({owner}:{owner:string}) {
  const storageKey = 'compshop.checkout.'+owner;
  const [pending,setPending] = useState<Submission|null>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey)??'null'); }catch{return null;}
  });
  const [address,setAddress] = useState<Address>(pending?.shippingAddress??emptyAddress);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const review = useLoad<Preview>('/api/checkout/preview'), quote = review.data;
  const navigate = useNavigate(), cart = useCart();
  async function submit(e:FormEvent) {
    e.preventDefault();
    if(lock.current || (!pending && !quote?.canCheckout))return;
    const invalid=Object.values(validateAddress({...address,isDefault:false}))[0];
    if(invalid){setError(invalid);return;}
    lock.current=true;setBusy(true);setError('');
    const body = pending??{ shippingAddress:address,paymentMethod:'online' as const,quoteFingerprint:quote!.quoteFingerprint,checkoutRequestId:crypto.randomUUID() };
    try {
      sessionStorage.setItem(storageKey,JSON.stringify(body));setPending(body);
      const {order,payment} = await api<{order:Order;payment?:CheckoutOptions|null}>('/api/checkout','POST',body);
      sessionStorage.removeItem(storageKey);
      let notice='';
      if(mounted.current && payment) {
        try { await pay(order.id,payment); } catch(e) { notice=message(e); }
      } else if(payment===null) notice='Your order is saved. Retry payment from this page.';
      if(mounted.current){cart.refresh();navigate('/order-confirmation/'+order.id,{replace:true,state:{notice}});}
    }catch(e){
      if(!mounted.current)return;
      if(e instanceof ApiError && [400,409].includes(e.status)){
        sessionStorage.removeItem(storageKey);setPending(null);review.reload();
      }
      setError(message(e));
    }finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  return <form onSubmit={submit} className="shop-container max-w-2xl space-y-5 py-8">
    <Link to="/cart">Back to cart</Link><h1 className="text-2xl font-bold">Checkout</h1>
    {(error||review.error) && <p role="alert">{error||review.error} <button type="button" onClick={review.reload}>Refresh review</button></p>}
    {pending && <p role="status">Your submission is saved in this tab. Retry it to retrieve the order or finish placing it.</p>}
    {!quote && !review.error && <p>Loading checkout review…</p>}
    {quote && !pending && <section className="space-y-2"><h2 className="font-bold">Order review</h2>
      {!quote.items.length && !quote.issues.length && <p>Your cart is empty.</p>}
      {quote.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} · {amount(i.lineTotalMinor)}</p>)}
      {quote.changedPrices.length>0 && <p role="status">Prices changed since you added items. Review the current total below.</p>}
      {quote.issues.map(i=><p role="alert" key={i.productId}>{i.productId} · {i.reason==='insufficient_stock'?'Insufficient stock':'Unavailable'}</p>)}
      <strong>Total {amount(quote.totalMinor)}</strong></section>}
    {(pending || quote?.canCheckout) && <>
      <fieldset disabled={busy||!!pending} className="grid gap-3 sm:grid-cols-2"><legend className="font-bold mb-2">Delivery address</legend>
        {(Object.keys(fields) as (keyof Address)[]).map(key=><label key={key}>{fields[key]}
          <input className="block w-full rounded border border-border bg-surface p-2" required value={address[key]}
            maxLength={key==='street'?240:key==='postalCode'?12:key==='phone'?32:key==='fullName'?80:100}
            onChange={e=>setAddress({...address,[key]:e.target.value})}/></label>)}</fieldset>
      <section className="space-y-2"><h2 className="font-bold">Online payment</h2>
        {quote?.paymentEnabled ? <p>Pay using Razorpay Test Mode. Items are reserved for 15 minutes.</p> : <p>Online payment integration is not available yet. This will create a pending order and reserve items for 15 minutes. No payment will be collected.</p>}</section>
      <button disabled={busy} className="rounded bg-accent px-4 py-2 font-semibold text-white">{busy?'Submitting…':pending?'Retry checkout':quote?.paymentEnabled?'Pay with Razorpay':'Continue to payment setup'}</button>
    </>}
  </form>;
}
