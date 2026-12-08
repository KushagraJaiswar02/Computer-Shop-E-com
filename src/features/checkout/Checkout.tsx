import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../services/api';
import { validateAddress } from '../../services/account/validation';
import { useAuth } from '../account/useAuth';
import { useCart } from '../cart/useCart';
import { amount, message, useLoad, type Item, type Order } from './Orders';

import { isOperationId, pay, paymentOperation, PaymentVerificationError, type CheckoutOptions } from './razorpay';

type Preview = { paymentEnabled:boolean; items:Item[]; issues:{productId:string;reason:string}[]; changedPrices:string[];
  totalMinor:number; quoteFingerprint:string; canCheckout:boolean };
const fields = {fullName:'Full name',street:'Street address',city:'City',state:'State',postalCode:'Postal code',phone:'Phone number'};
type Address = Record<keyof typeof fields,string>;
type Submission = { shippingAddress:Address; paymentMethod:'online'; quoteFingerprint:string; checkoutRequestId:string };
const emptyAddress: Address = {fullName:'',street:'',city:'',state:'',postalCode:'',phone:''};
const lengths = {fullName:80,street:240,city:100,state:100,postalCode:12,phone:32};

function readDraft(key:string):{pending:Submission|null; malformed?:boolean; storageError?:string} {
  let raw:string|null;
  try { raw = sessionStorage.getItem(key); }
  catch { return {pending:null,storageError:'This browser is blocking checkout storage. Enable storage and reload this tab before placing an order.'}; }
  if (raw===null) return {pending:null};
  try {
    const value:Partial<Submission>|null = JSON.parse(raw);
    const address = value?.shippingAddress;
    if (value && isOperationId(value.checkoutRequestId) && value.paymentMethod==='online' &&
        typeof value.quoteFingerprint==='string' && /^[a-f0-9]{64}$/.test(value.quoteFingerprint) &&
        address && Object.keys(address).length===Object.keys(fields).length &&
        (Object.keys(fields) as (keyof Address)[]).every(field=>typeof address[field]==='string' && address[field].length<=lengths[field]) &&
        !Object.keys(validateAddress({...address,isDefault:false})).length) {
      return {pending:{checkoutRequestId:value.checkoutRequestId,quoteFingerprint:value.quoteFingerprint,paymentMethod:'online',shippingAddress:address}};
    }
  } catch { /* An unreadable draft requires explicit review before removal. */ }
  return {pending:null,malformed:true};
}

export function CheckoutPage() {
  const owner = useAuth().user!.id;
  return <CheckoutForm key={owner} owner={owner}/>;
}
function CheckoutForm({owner}:{owner:string}) {
  const storageKey = 'compshop.checkout.'+owner;
  const [recovery,setRecovery] = useState(()=>readDraft(storageKey));
  const {pending, malformed, storageError} = recovery;
  const [address,setAddress] = useState<Address>(pending?.shippingAddress??emptyAddress);
  const [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const review = useLoad<Preview>('/api/checkout/preview'), quote = review.data;
  const navigate = useNavigate(), cart = useCart();
  function clearDraft() {
    try { sessionStorage.removeItem(storageKey); setRecovery({pending:null}); return true; }
    catch {
      setRecovery(current=>({...current,storageError:'The saved checkout could not be cleared. Enable browser storage and check order history before placing another order.'}));
      return false;
    }
  }
  async function submit(e:FormEvent) {
    e.preventDefault();
    if(lock.current || malformed || storageError || (!pending && !quote?.canCheckout))return;
    const invalid=Object.values(validateAddress({...address,isDefault:false}))[0];
    if(invalid){setError(invalid);return;}
    lock.current=true;setBusy(true);setError('');
    const body = pending??{ shippingAddress:address,paymentMethod:'online' as const,quoteFingerprint:quote!.quoteFingerprint,checkoutRequestId:crypto.randomUUID() };
    try {
      if (!pending) {
        try { sessionStorage.setItem(storageKey,JSON.stringify(body)); }
        catch {
          setRecovery({pending:null,storageError:'This tab could not save the checkout for recovery. No order request was sent. Free browser storage or enable it, then reload.'});
          return;
        }
        setRecovery({pending:body});
      }
      const {order,payment} = await api<{order:Order;payment?:CheckoutOptions|null}>('/api/checkout','POST',body,AbortSignal.timeout(25000));
      let notice='', verificationPending=false, storageWarning='';
      try {
        if (order.status==='awaiting_payment' && payment!==undefined) paymentOperation(order.id,body.checkoutRequestId);
        if (!clearDraft()) storageWarning='Your order is saved. This tab could not clear the old checkout draft. Use this order or order history to continue.';
      } catch {
        storageWarning='Your order is saved, but this tab could not save the payment reference. Keep this tab open and use this order to continue. The original checkout draft was kept for recovery.';
      }
      if(mounted.current && payment && !pending && !storageWarning) {
        try { await pay(order.id,payment); }
        catch(e) { notice=message(e); verificationPending=e instanceof PaymentVerificationError; }
      } else if(pending && payment) notice='Your order was recovered. Review its status here before opening payment.';
      else if(payment===null) notice='Your order is saved. Payment setup is unresolved. Refresh this order or retry here in the original tab.';
      if(mounted.current){cart.refresh();navigate('/order-confirmation/'+order.id,{replace:true,state:{
        notice,verificationPending,storageWarning,setupUnresolved:payment===null,
      }});}
    }catch(e){
      if(!mounted.current)return;
      if(e instanceof ApiError && e.status===409 && [
        'Cart is empty or contains unavailable quantities.','Cart or price changed. Review the new quote.',
        'Cart changed. Review the new quote.','Stock or price changed. Review your cart.',
      ].includes(e.message)){
        clearDraft();review.reload();cart.refresh();setError(e.message);
      } else if (e instanceof ApiError && e.status===409) {
        review.reload();
        setError(e.message+' Check your order history before placing another order. This tab kept your checkout reference.');
      } else {
        setError(message(e)+' The order outcome is unknown. Check order history or retry this saved checkout in this tab.');
      }
    }finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  return <form onSubmit={submit} className="shop-container max-w-2xl space-y-5 py-8">
    <Link to="/cart">Back to cart</Link><h1 className="text-2xl font-bold">Checkout</h1>
    <p>Already submitted or closed the checkout tab? <Link className="underline" to="/account/orders">Check order history</Link> before placing another order.</p>
    {storageError && <p role="alert">{storageError}</p>}
    {malformed && <div role="alert"><p>This tab has an unreadable saved checkout. Check order history for an existing order before clearing the draft.</p>
      <button type="button" disabled={!!storageError} onClick={clearDraft}>Clear unreadable draft after checking orders</button></div>}
    {(error||review.error) && <p role="alert">{error||review.error} <button type="button" onClick={review.reload}>Refresh review</button></p>}
    {pending && <p role="status">Your submission is saved in this tab. Retry it to retrieve the order or finish placing it.</p>}
    {!quote && !review.error && <p>Loading checkout review…</p>}
    {quote && !pending && <section className="space-y-2"><h2 className="font-bold">Order review</h2>
      {!quote.items.length && !quote.issues.length && <p>Your cart is empty.</p>}
      {quote.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} · {amount(i.lineTotalMinor)}</p>)}
      {quote.changedPrices.length>0 && <p role="status">Prices changed since you added items. Review the current total below.</p>}
      {quote.issues.map(i=><p role="alert" key={i.productId}>{i.productId} · {i.reason==='insufficient_stock'?'Insufficient stock':'Unavailable'}</p>)}
      <strong>Total {amount(quote.totalMinor)}</strong></section>}
    {!malformed && (pending || quote?.canCheckout) && <>
      <fieldset disabled={busy||!!pending} className="grid gap-3 sm:grid-cols-2"><legend className="font-bold mb-2">Delivery address</legend>
        {(Object.keys(fields) as (keyof Address)[]).map(key=><label key={key}>{fields[key]}
          <input className="block w-full rounded border border-border bg-surface p-2" required value={address[key]}
            maxLength={lengths[key]}
            onChange={e=>setAddress({...address,[key]:e.target.value})}/></label>)}</fieldset>
      <section className="space-y-2"><h2 className="font-bold">Online payment</h2>
        {quote?.paymentEnabled ? <p>Pay using Razorpay Test Mode. Items are reserved for 15 minutes.</p> : <p>Online payment integration is not available yet. This will create a pending order and reserve items for 15 minutes. No payment will be collected.</p>}</section>
      <button disabled={busy || !!storageError} className="rounded bg-accent px-4 py-2 font-semibold text-white">{busy?'Submitting…':pending?'Retry checkout':quote?.paymentEnabled?'Pay with Razorpay':'Continue to payment setup'}</button>
    </>}
  </form>;
}
