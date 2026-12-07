import { api } from '../../services/api';

export type CheckoutOptions = { key:string; order_id:string; amount:number; currency:'INR' };
type Result = { razorpay_payment_id:string; razorpay_order_id:string; razorpay_signature:string };
type Popup = { open():void; close():void; on(name:string,handler:()=>void):void };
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
    const popup=new Checkout({...options,name:'Computer Shop',retry:{enabled:false},handler:resolve,
      modal:{ondismiss:()=>reject(new Error('Payment window closed. Check your order before retrying.'))}});
    popup.on('payment.failed',()=>{reject(new Error('Payment attempt failed. Check your order before retrying.'));popup.close();});
    popup.open();
  });
  const {razorpay_payment_id,razorpay_order_id,razorpay_signature}=result;
  try {
    await api('/api/orders/'+orderId+'/payment/verify' as `/api/${string}`,'POST',
      {razorpay_payment_id,razorpay_order_id,razorpay_signature});
  } catch {
    throw new Error('Payment verification is uncertain. Check your order status before trying payment again.');
  }
}
