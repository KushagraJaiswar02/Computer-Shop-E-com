import { useEffect,useRef,useState } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { api } from '../../services/api';
import { amount,useLoad } from '../../features/checkout/Orders';
import { AdminButton,AdminModal,EmptyState,Field,LoadingSkeleton,PageHeading,PaginationBar,Panel,StatusBadge } from './AdminUi';

type Customer={id:string;name:string;email:string;role:string;isActive:boolean;createdAt:string;orderCount:number;mostRecentOrder?:string};
type Summary={totalOrders:number;deliveredCount:number;capturedMinor:number;refundedMinor:number;netCapturedMinor:number;incompleteCount:number;mostRecentOrder:string|null};
type Activity={id:string;createdAt:string;status:string;paymentStatus:string;totalMinor:number;currency:string;capturedMinor:number|null;refundedMinor:number|null;pendingMinor:number|null;refundStatus?:string};
type Audit={actorId:string;action:string;reason:string;previousActive:boolean;newActive:boolean;at:string};
const date=(value?:string|null)=>value ? new Date(value).toLocaleString() : 'Not recorded';
const errorText=(error:unknown)=>error instanceof Error ? error.message : 'The request failed.';
function CustomerDetail({id,close,changed}:{id:string;close:()=>void;changed:()=>void}) {
  const [orderPage,setOrderPage]=useState(1),[auditPage,setAuditPage]=useState(1),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false),path=`/api/admin/customers/${encodeURIComponent(id)}` as const;
  const {data,error:detailError,reload}=useLoad<{customer:Customer;summary:Summary;securityActionsEnabled:boolean}>(path);
  const {data:activity,error:activityError,reload:reloadActivity}=useLoad<{orders:Activity[];total:number}>(`${path}/activity?page=${orderPage}&limit=20`);
  const {data:audit,error:auditError,reload:reloadAudit}=useLoad<{events:Audit[];total:number}>(`${path}/audit?page=${auditPage}&limit=20`);
  async function changeStatus() {
    if(!data||lock.current)return;
    if(!reason.trim()){setError('Enter a reason for this account change.');return;}
    const action=data.customer.isActive?'suspend':'reactivate';
    if(!window.confirm(`${action==='suspend'?'Suspend':'Reactivate'} ${data.customer.name}? ${action==='suspend'?'Existing sessions will be invalidated.':''}`))return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{await api(`/api/admin/customer-security/${encodeURIComponent(id)}/${action}`,'POST',{reason:reason.trim()});setNotice(`Customer ${action==='suspend'?'suspended':'reactivated'}.`);setReason('');reload();reloadAudit();changed();}
    catch(e){setError(errorText(e));reload();reloadAudit();changed();}finally{lock.current=false;setBusy(false);}
  }
  return <AdminModal title="Customer details" onClose={()=>{if(!busy)close();}} wide>
    {detailError && <p role="alert">{detailError} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !detailError && <p>Loading customer…</p>}
    {data && <div className="au-stack"><Panel title="Account"><p>{data.customer.name} · {data.customer.email}</p><p>{id} · <StatusBadge tone={data.customer.isActive?'success':'danger'} dot>{data.customer.isActive?'Active':'Suspended'}</StatusBadge> · Registered {date(data.customer.createdAt)}</p>
      {data.securityActionsEnabled ? <><Field label="Account action reason"><textarea maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></Field><AdminButton disabled={busy} variant="danger" onClick={()=>void changeStatus()}>{busy?'Saving…':data.customer.isActive?'Suspend customer':'Reactivate customer'}</AdminButton></> : <p>Account changes are unavailable in this environment.</p>}
      {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}</Panel>
      <Panel title="Financial summary"><p>{data.summary.totalOrders} orders · {data.summary.deliveredCount} delivered and paid · Latest {date(data.summary.mostRecentOrder)}</p>
        <p>Captured {amount(data.summary.capturedMinor)} · Processed refunds {amount(data.summary.refundedMinor)} · Net captured {amount(data.summary.netCapturedMinor)}</p>
        <p>Captured totals include matching captured payments on cancelled orders. Processed refunds are deducted separately. Pending or failed attempts are excluded.</p>
        {data.summary.incompleteCount>0 && <p role="status">{data.summary.incompleteCount} orders have missing or inconsistent payment/refund records. Totals are incomplete.</p>}</Panel>
      <Panel title="Order activity">{activityError && <p role="alert">{activityError} <AdminButton onClick={reloadActivity}>Retry</AdminButton></p>}{!activity && !activityError && <p>Loading orders…</p>}{activity?.orders.length===0 && <p>No orders.</p>}
        {activity?.orders.map(order=><div className="au-panel" key={order.id}><Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(order.id)}`}>{order.id}</Link><p>{date(order.createdAt)} · Order {order.status} · Payment {order.paymentStatus}</p>
          <p>Order total {amount(order.totalMinor)} {order.currency} · Captured {order.capturedMinor===null?'Not recorded':amount(order.capturedMinor)} · Refunded {order.refundedMinor===null?'Not recorded':amount(order.refundedMinor)} · Pending {order.pendingMinor===null?'Not applicable':amount(order.pendingMinor)}</p><p>Refund status {order.refundStatus ?? 'Not recorded'}</p></div>)}
        {activity && <PaginationBar page={orderPage} total={activity.total} label="orders" onPageChange={setOrderPage}/>}</Panel>
      <Panel title="Account action history">{auditError && <p role="alert">{auditError} <AdminButton onClick={reloadAudit}>Retry</AdminButton></p>}{!audit && !auditError && <p>Loading history…</p>}{audit?.events.length===0 && <p>No account actions recorded.</p>}
        {audit?.events.map((event,index)=><div className="au-panel" key={`${event.at}-${index}`}><p>{event.action} · Administrator {event.actorId} · {date(event.at)}</p><p>{event.previousActive?'Active':'Suspended'} → {event.newActive?'Active':'Suspended'} · {event.reason}</p></div>)}{audit && <PaginationBar page={auditPage} total={audit.total} label="events" onPageChange={setAuditPage}/>}</Panel>
    </div>}
  </AdminModal>;
}
export function AdminCustomersPage() {
  const [params,setParams]=useSearchParams();
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[status,setStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[sort,setSort]=useState('date-desc'),[page,setPage]=useState(1);
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(timer);},[search]);
  const queryParams=new URLSearchParams({page:String(page),limit:'20',sort});if(query)queryParams.set('q',query);if(status)queryParams.set('status',status);if(from)queryParams.set('from',from);if(to)queryParams.set('to',to);
  const {data,error,reload}=useLoad<{customers:Customer[];total:number}>(`/api/admin/customers?${queryParams}`);
  const selected=params.get('customer');
  function select(id?:string){const next=new URLSearchParams(params);id?next.set('customer',id):next.delete('customer');setParams(next);}
  return <div className="au-stack"><PageHeading title="Customers" description="Customer accounts, order summaries, and security management."/>
    <div className="au-toolbar"><label className="au-search"><Search size={16}/><input aria-label="Search customers" placeholder="Name, email or customer ID…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <select aria-label="Account status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option></select>
      <label className="au-actions" style={{gap:'6px'}}><span className="au-muted" style={{fontSize:'var(--text-xs)'}}>From</span><input aria-label="Registration from (UTC)" type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label>
      <label className="au-actions" style={{gap:'6px'}}><span className="au-muted" style={{fontSize:'var(--text-xs)'}}>To</span><input aria-label="Registration to (UTC)" type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label>
      <select aria-label="Sort customers" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option></select></div>
    {error && <Panel><p role="alert" className="au-error">{error} <AdminButton size="sm" onClick={reload}>Retry</AdminButton></p></Panel>}
    {!data && !error && <LoadingSkeleton rows={5} label="Loading customers"/>}
    {data?.customers.length===0 && <EmptyState icon={<Users size={20}/>} title="No customers match these filters" description="Try adjusting your status filter, date range, or search query."/>}
    {!!data?.customers.length && <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Customer</th><th>Status</th><th>Registered</th><th>Orders</th><th>Latest order</th><th>Details</th></tr></thead><tbody>{data.customers.map(customer=><tr key={customer.id}>
      <td data-label="Customer"><strong>{customer.name}</strong><small className="block au-muted">{customer.email}</small><small className="block au-muted au-num">{customer.id} · {customer.role}</small></td><td data-label="Status"><StatusBadge tone={customer.isActive?'success':'danger'} dot>{customer.isActive?'Active':'Suspended'}</StatusBadge></td>
      <td data-label="Registered" className="au-muted">{date(customer.createdAt)}</td><td data-label="Orders" className="au-num">{customer.orderCount}</td><td data-label="Latest order" className="au-muted">{date(customer.mostRecentOrder)}</td><td data-label="Details"><AdminButton size="sm" onClick={()=>select(customer.id)}>View customer</AdminButton></td></tr>)}</tbody></table></div>}
    {data && <PaginationBar total={data.total} page={page} pageSize={20} label="customers" onPageChange={setPage}/>} {selected && <CustomerDetail key={selected} id={selected} close={()=>select()} changed={reload}/>}
  </div>;
}
