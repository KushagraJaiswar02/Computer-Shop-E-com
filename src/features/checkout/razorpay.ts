import { api } from '../../services/api';

export type CheckoutOptions = { key:string; order_id:string; amount:number; currency:'INR' };
export const isOperationId = (value:unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
export class PaymentStorageError extends Error {}
export class PaymentVerificationError extends Error {}
export const verificationUncertain = 'Payment verification is uncertain. Check your order status before trying payment again.';
const originalOperations = new Map<string,string>();

export function paymentOperation(orderId:string, initial?:string) {
  const key = 'compshop.payment.' + orderId;
  if (initial) originalOperations.set(orderId,initial);
  else if (originalOperations.has(orderId)) return originalOperations.get(orderId)!;
  try {
    const saved = sessionStorage.getItem(key);
    if (!initial && saved!==null) {
      if (!isOperationId(saved)) throw new Error('Invalid saved payment reference');
      return saved;
    }
    const id = initial ?? crypto.randomUUID();
    sessionStorage.setItem(key,id);
    return id;
  } catch {
    throw new PaymentStorageError('This tab could not save or read the payment reference. Check the order status before trying again.');
  }
}
type Result = { razorpay_payment_id:string; razorpay_order_id:string; razorpay_signature:string };
type FailureEvent = { error?: { code?: string; description?: string; reason?: string; step?: string; source?: string } };
type Popup = { open():void; close():void; on(name:string,handler:(response?:FailureEvent)=>void):void };
type Constructor = new (options:CheckoutOptions & {name:string; handler:(result:Result)=>void;
  modal:{ondismiss:()=>void}; retry:{enabled:boolean}})=>Popup;
declare global { interface Window { Razorpay?:Constructor } }
let loading:Promise<Constructor>|undefined;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (!loading) loading=new Promise<Constructor>((resolve,reject)=>{
    const script=document.createElement('script');
    const fail=()=>{ clearTimeout(timer);script.remove();reject(new Error('Payment window could not load. Retry from your order.')); };
    const timer=setTimeout(fail,15000);
    script.src='https://checkout.razorpay.com/v1/checkout.js';
    script.async=true;
    script.onload=()=>{clearTimeout(timer);if(window.Razorpay) resolve(window.Razorpay);else fail();};
    script.onerror=fail;
    document.head.appendChild(script);
  }).finally(()=>{loading=undefined;});
  return loading;
}
export async function pay(orderId:string, options:CheckoutOptions) {
  const Checkout=await loadCheckout();
  const result=await new Promise<Result>((resolve,reject)=>{
    const popup=new Checkout({...options,name:'Shridhi Computech',retry:{enabled:false},handler:resolve,
      modal:{ondismiss:()=>reject(new Error('Payment window closed. Check your order before retrying.'))}});
    popup.on('payment.failed',(response)=>{
      const err = response?.error;
      const details = [err?.description, err?.code && `(${err.code})`, err?.reason && `reason: ${err.reason}`]
        .filter(Boolean)
        .join(' ');
      reject(new Error(details ? `Payment attempt failed: ${details}` : 'Payment attempt failed. Check your order before retrying.'));
      popup.close();
    });
    popup.open();
  });
  const {razorpay_payment_id,razorpay_order_id,razorpay_signature}=result;
  try {
    await api('/api/orders/'+orderId+'/payment/verify' as `/api/${string}`,'POST',
      {razorpay_payment_id,razorpay_order_id,razorpay_signature},AbortSignal.timeout(25000));
  } catch {
    throw new PaymentVerificationError(verificationUncertain);
  }
}
