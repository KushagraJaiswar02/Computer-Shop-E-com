import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { amount, useLoad, type Order } from '../../features/checkout/Orders';
import { AdminButton, AdminList, AdminModal, Badge, Panel } from './AdminUi';
type StaffOrder = Order & {shippingAddress:{fullName:string;phone:string;street:string;city:string;state:string;postalCode:string};updatedAt:string};
type Details = {order:StaffOrder; payment?:{status:string;binding?:{customerId:string;providerOrderId?:string};
  attempts:{_id:string;providerStatus:string;status:string;updatedAt:string;failureCode?:string}[];
  refund?:{status:string;providerRefundId?:string;updatedAt:string;lastFailureAt?:string}}};
function Detail({id,close}:{id:string;close:()=>void}) {
  const {data,error,reload}=useLoad<Details>(`/api/admin/orders/${encodeURIComponent(id)}`);
  const order=data?.order,payment=data?.payment;
  return <AdminModal title={'Order '+id} onClose={close}>
    {error && <p role="alert">{error}</p>}<AdminButton onClick={reload}>Refresh order</AdminButton>
    {order && <div className="au-stack"><Badge>{order.status}</Badge><Panel title="Customer and delivery">
      {order.shippingAddress.fullName} · {order.shippingAddress.phone}<br/>{order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
      {payment?.binding && <p>Customer ID · {payment.binding.customerId}</p>}</Panel>
      <Panel title="Items">{order.items.map(i=><p key={i.productId}>{i.quantity} × {i.name} · {amount(i.lineTotalMinor)}</p>)}<strong>{amount(order.totalMinor)}</strong></Panel>
      <Panel title="Payment"><p>{order.paymentMethod} · {order.paymentStatus}</p><p>Created {new Date(order.createdAt).toLocaleString()} · Updated {new Date(order.updatedAt).toLocaleString()}</p>
      {payment?.binding && <p>Razorpay order · {payment.binding.providerOrderId??'Creation pending'}</p>}
      {payment?.attempts.map(p=><p key={p._id}>{p._id} · {p.providerStatus} · {p.status} {p.failureCode} · {new Date(p.updatedAt).toLocaleString()}</p>)}
      {payment?.refund && <p>Refund · {payment.refund.status} {payment.refund.providerRefundId} · {new Date(payment.refund.updatedAt).toLocaleString()}{payment.refund.lastFailureAt && <small> · Last provider lookup/request error {new Date(payment.refund.lastFailureAt).toLocaleString()}</small>}</p>}</Panel></div>}
  </AdminModal>;
}
export function AdminOrdersPage() {
  const [params,setParams]=useSearchParams(),[page,setPage]=useState(1);
  const {data,error,reload}=useLoad<{orders:StaffOrder[];total:number}>(`/api/admin/orders?page=${page}&limit=25`);
  const selected=params.get('order'), status=params.get('status')??'';
  const rows=(data?.orders??[]).filter(o=>!status || (status==='new' ? ['awaiting_payment','confirmed'].includes(o.status) : o.status===status));
  return <>{error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}
    <AdminList title="Orders" description="Shop orders and verified payment activity." rows={rows} loading={!data && !error}
      filters={<select aria-label="Filter order status" value={status} onChange={e=>{const next=new URLSearchParams(params);e.target.value?next.set('status',e.target.value):next.delete('status');setParams(next);}}><option value="">All statuses</option>{['new','awaiting_payment','confirmed','processing','shipped','delivered','cancelled','expired','returned'].map(s=><option key={s}>{s}</option>)}</select>}
      initialSearch={params.get('q')??''} searchText={o=>[o.id,o.shippingAddress.fullName,o.shippingAddress.phone,o.status].join(' ')}
      columns={[
        {key:'id',label:'Order',render:o=>o.id},{key:'customer',label:'Customer',render:o=>o.shippingAddress.fullName},
        {key:'total',label:'Total',render:o=>amount(o.totalMinor)},{key:'status',label:'Status',render:o=><Badge>{o.status}</Badge>},
        {key:'view',label:'Details',render:o=><AdminButton onClick={()=>setParams({order:o.id})}>View order</AdminButton>},
      ]}/>
    {page>1 && <AdminButton onClick={()=>setPage(page-1)}>Previous page</AdminButton>}
    {data && page*25<data.total && <AdminButton onClick={()=>setPage(page+1)}>Next page</AdminButton>}
    {selected && <Detail id={selected} close={()=>setParams({})}/>}</>;
}
