import { useEffect,useRef,useState } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  History,
  Info,
  Mail,
  RefreshCw,
  Search,
  Shield,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { api } from '../../services/api';
import { amount,useLoad } from '../../features/checkout/Orders';
import { AdminButton,AdminModal,EmptyState,Field,LoadingSkeleton,PageHeading,PaginationBar,Panel,StatusBadge,type StatusTone } from './AdminUi';

type Customer={id:string;name:string;email:string;role:string;isActive:boolean;createdAt:string;orderCount:number;mostRecentOrder?:string};
type Summary={totalOrders:number;deliveredCount:number;capturedMinor:number;refundedMinor:number;netCapturedMinor:number;incompleteCount:number;mostRecentOrder:string|null};
type Activity={id:string;createdAt:string;status:string;paymentStatus:string;totalMinor:number;currency:string;capturedMinor:number|null;refundedMinor:number|null;pendingMinor:number|null;refundStatus?:string};
type Audit={actorId:string;action:string;reason:string;previousActive:boolean;newActive:boolean;at:string};
const date=(value?:string|null)=>value ? new Date(value).toLocaleString() : 'Not recorded';
const shortDate=(value?:string|null)=>value ? new Date(value).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}) : 'Not recorded';
const errorText=(error:unknown)=>error instanceof Error ? error.message : 'The request failed.';
const initials=(name:string)=>{
  const parts=name.trim().split(/\s+/).filter(Boolean);
  if(parts.length===0)return '?';
  if(parts.length===1)return parts[0].slice(0,2).toUpperCase();
  return (parts[0][0]+parts[parts.length-1][0]).toUpperCase();
};
const orderTone=(status:string):StatusTone=>{
  const s=status.toLowerCase();
  if(['delivered','completed','paid','captured'].includes(s))return 'success';
  if(['cancelled','failed','refunded'].includes(s))return 'danger';
  if(['pending','processing','partially_refunded'].includes(s))return 'warning';
  if(['shipped','confirmed','placed'].includes(s))return 'info';
  return 'neutral';
};
const humanize=(value:string)=>value.replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());

function CopyIdChip({value,label}:{value:string;label:string}) {
  const [copied,setCopied]=useState(false);
  const timer=useRef<number|null>(null);
  useEffect(()=>()=>{if(timer.current)window.clearTimeout(timer.current);},[]);
  function copy() {
    navigator.clipboard?.writeText(value).then(()=>{
      setCopied(true);
      if(timer.current)window.clearTimeout(timer.current);
      timer.current=window.setTimeout(()=>setCopied(false),1800);
    }).catch(()=>undefined);
  }
  return (
    <button
      type="button"
      className={`au-od-copy ${copied?'copied':''}`}
      onClick={copy}
      title={`Copy ${label}`}
      aria-label={copied?`${label} copied`:`Copy ${label}`}
    >
      <span>{value}</span>
      {copied?<Check size={13}/>:<Copy size={13}/>}
    </button>
  );
}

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
  function refreshAll() {
    reload();
    reloadActivity();
    reloadAudit();
  }
  return <AdminModal title="Customer details" onClose={()=>{if(!busy)close();}} wide>
    <div className="au-od-shell">
      {detailError && (
        <div className="au-od-banner danger" role="alert">
          <span className="au-od-banner-lead"><AlertTriangle size={16}/><span>{detailError}</span></span>
          <AdminButton size="sm" onClick={reload}>Retry</AdminButton>
        </div>
      )}
      {!data && !detailError && <LoadingSkeleton rows={4} label="Loading customer"/>}
      {data && <>
        <section className="au-od-hero" aria-label="Customer overview">
          <div className="au-cd-hero-top">
            <div className="au-cd-identity">
              <div className="au-od-avatar au-cd-avatar" aria-hidden="true">{initials(data.customer.name)}</div>
              <div className="au-cd-identity-text">
                <div className="au-cd-name-row">
                  <strong className="au-cd-name">{data.customer.name}</strong>
                  <StatusBadge tone={data.customer.isActive?'success':'danger'} dot>
                    {data.customer.isActive?'Active':'Suspended'}
                  </StatusBadge>
                  <StatusBadge tone="neutral">{humanize(data.customer.role)}</StatusBadge>
                </div>
                <div className="au-cd-meta-row">
                  <span className="au-cd-meta-item"><Mail size={13}/>{data.customer.email}</span>
                  <span className="au-cd-meta-item" title={date(data.customer.createdAt)}>
                    <Calendar size={13}/>Registered {date(data.customer.createdAt)}
                  </span>
                </div>
              </div>
            </div>
            <div className="au-cd-hero-actions">
              <CopyIdChip value={id} label="customer ID"/>
              <AdminButton size="sm" aria-label="Refresh customer details" onClick={refreshAll} title="Refresh">
                <RefreshCw size={13}/> Refresh
              </AdminButton>
            </div>
          </div>

          <div className="au-od-metrics">
            <div className="au-od-metric">
              <span className="au-od-metric-label">Net captured</span>
              <span className="au-od-metric-value lg">{amount(data.summary.netCapturedMinor)}</span>
              <span className="au-od-metric-sub au-num">Captured {amount(data.summary.capturedMinor)}</span>
            </div>
            <div className="au-od-metric">
              <span className="au-od-metric-label">Orders</span>
              <span className="au-od-metric-value lg">{data.summary.totalOrders}</span>
              <span className="au-od-metric-sub au-num">{data.summary.deliveredCount} delivered and paid</span>
            </div>
            <div className="au-od-metric">
              <span className="au-od-metric-label">Processed refunds</span>
              <span className="au-od-metric-value lg">{amount(data.summary.refundedMinor)}</span>
              <span className="au-od-metric-sub">Deducted separately</span>
            </div>
            <div className="au-od-metric">
              <span className="au-od-metric-label">Latest order</span>
              <span className="au-od-metric-value" title={date(data.summary.mostRecentOrder)}>
                {shortDate(data.summary.mostRecentOrder)}
              </span>
              <span className="au-od-metric-sub">
                {data.summary.mostRecentOrder ? new Date(data.summary.mostRecentOrder).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : 'No order history'}
              </span>
            </div>
          </div>

          <p className="au-cd-footnote">
            <Info size={13}/>
            <span>Captured totals include matching captured payments on cancelled orders. Processed refunds are deducted separately. Pending or failed attempts are excluded.</span>
          </p>
        </section>

        {data.summary.incompleteCount>0 && (
          <div className="au-od-banner warning" role="status">
            <span className="au-od-banner-lead">
              <AlertTriangle size={16}/>
              <span>{data.summary.incompleteCount} orders have missing or inconsistent payment/refund records. Totals are incomplete.</span>
            </span>
          </div>
        )}

        {error && (
          <div className="au-od-banner danger" role="alert">
            <span className="au-od-banner-lead"><AlertTriangle size={16}/><span>{error}</span></span>
          </div>
        )}
        {notice && (
          <div className="au-od-banner success" role="status">
            <span className="au-od-banner-lead"><CheckCircle2 size={16}/><span>{notice}</span></span>
          </div>
        )}

        {data.securityActionsEnabled ? (
          <section className="au-od-card" aria-label="Account controls">
            <div className="au-od-card-head">
              <div className="au-od-card-title">
                <span className="au-od-card-icon"><Shield size={15}/></span>
                <span>Account controls</span>
              </div>
              <StatusBadge tone={data.customer.isActive?'success':'danger'} dot>
                {data.customer.isActive?'Currently active':'Currently suspended'}
              </StatusBadge>
            </div>
            <div className="au-cd-security-form">
              <Field label="Account action reason" help="Recorded in the account action history and required before changing status.">
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder={data.customer.isActive?'Explain why this account is being suspended…':'Explain why this account is being reactivated…'}
                  value={reason}
                  onChange={e=>setReason(e.target.value)}
                />
              </Field>
              <div className="au-cd-security-actions">
                <span className="au-muted au-num" style={{fontSize:'var(--text-xs)'}}>{reason.length}/500</span>
                <AdminButton
                  disabled={busy}
                  variant={data.customer.isActive?'danger':'primary'}
                  onClick={()=>void changeStatus()}
                >
                  {busy?'Saving…':data.customer.isActive?'Suspend customer':'Reactivate customer'}
                </AdminButton>
              </div>
            </div>
          </section>
        ) : (
          <div className="au-cd-env-note" role="note">
            <Shield size={15}/>
            <span>Account changes are unavailable in this environment.</span>
          </div>
        )}

        <section className="au-od-card" aria-label="Order activity">
          <div className="au-od-card-head">
            <div className="au-od-card-title">
              <span className="au-od-card-icon"><ShoppingBag size={15}/></span>
              <span>Order activity</span>
            </div>
            {activity && <StatusBadge tone="neutral">{activity.total} {activity.total===1?'order':'orders'}</StatusBadge>}
          </div>
          {activityError && (
            <div className="au-od-banner danger" role="alert">
              <span className="au-od-banner-lead"><AlertTriangle size={16}/><span>{activityError}</span></span>
              <AdminButton size="sm" onClick={reloadActivity}>Retry</AdminButton>
            </div>
          )}
          {!activity && !activityError && <LoadingSkeleton rows={2} label="Loading orders"/>}
          {activity?.orders.length===0 && (
            <div className="au-cd-empty">
              <span className="au-cd-empty-icon" aria-hidden="true"><ShoppingBag size={18}/></span>
              <div>
                <strong>No orders yet</strong>
                <p>Orders placed by this customer will appear here.</p>
              </div>
            </div>
          )}
          {!!activity?.orders.length && (
            <div className="au-cd-list">
              {activity.orders.map(order=>(
                <article className="au-od-subcard" key={order.id}>
                  <div className="au-od-subcard-top">
                    <div className="au-cd-order-id">
                      <Link className="au-link au-cd-order-link" to={`/admin/orders?order=${encodeURIComponent(order.id)}`}>
                        <span className="au-od-sku">{order.id}</span>
                        <ExternalLink size={12}/>
                      </Link>
                      <span className="au-od-event-time">{date(order.createdAt)}</span>
                    </div>
                    <div className="au-od-badges">
                      <StatusBadge tone={orderTone(order.status)} dot>{humanize(order.status)}</StatusBadge>
                      <StatusBadge tone={orderTone(order.paymentStatus)}>Payment: {humanize(order.paymentStatus)}</StatusBadge>
                    </div>
                  </div>
                  <div className="au-cd-order-grid">
                    <div className="au-od-kv">
                      <small>Order total</small>
                      <span className="au-cd-kv-strong">{amount(order.totalMinor)} {order.currency}</span>
                    </div>
                    <div className="au-od-kv">
                      <small>Captured</small>
                      <span>{order.capturedMinor===null?'Not recorded':amount(order.capturedMinor)}</span>
                    </div>
                    <div className="au-od-kv">
                      <small>Refunded</small>
                      <span>{order.refundedMinor===null?'Not recorded':amount(order.refundedMinor)}</span>
                    </div>
                    <div className="au-od-kv">
                      <small>Pending</small>
                      <span>{order.pendingMinor===null?'Not applicable':amount(order.pendingMinor)}</span>
                    </div>
                    <div className="au-od-kv">
                      <small>Refund status</small>
                      <span>{order.refundStatus ? humanize(order.refundStatus) : 'Not recorded'}</span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {activity && (
            <div className="au-cd-card-foot">
              <PaginationBar page={orderPage} total={activity.total} label="orders" onPageChange={setOrderPage}/>
            </div>
          )}
        </section>

        <section className="au-od-card" aria-label="Account action history">
          <div className="au-od-card-head">
            <div className="au-od-card-title">
              <span className="au-od-card-icon"><History size={15}/></span>
              <span>Account action history</span>
            </div>
            {audit && <StatusBadge tone="neutral">{audit.total} {audit.total===1?'event':'events'}</StatusBadge>}
          </div>
          {auditError && (
            <div className="au-od-banner danger" role="alert">
              <span className="au-od-banner-lead"><AlertTriangle size={16}/><span>{auditError}</span></span>
              <AdminButton size="sm" onClick={reloadAudit}>Retry</AdminButton>
            </div>
          )}
          {!audit && !auditError && <LoadingSkeleton rows={2} label="Loading history"/>}
          {audit?.events.length===0 && (
            <div className="au-cd-empty">
              <span className="au-cd-empty-icon" aria-hidden="true"><History size={18}/></span>
              <div>
                <strong>No account actions recorded</strong>
                <p>Account suspensions and reactivations will be logged here.</p>
              </div>
            </div>
          )}
          {!!audit?.events.length && (
            <div className="au-od-timeline">
              {audit.events.map((event,index)=>{
                const tone=event.newActive?'success':'danger';
                return (
                  <div className="au-od-event" key={`${event.at}-${index}`}>
                    <div className="au-od-event-rail" aria-hidden="true">
                      <span className={`au-od-event-dot ${tone}`}/>
                      <span className="au-od-event-line"/>
                    </div>
                    <div className="au-od-event-body">
                      <div className="au-od-event-head">
                        <strong>{humanize(event.action)}</strong>
                        <span className="au-od-event-time">{date(event.at)}</span>
                      </div>
                      <div className="au-od-event-meta">
                        <span className="au-od-transition">
                          {event.previousActive?'Active':'Suspended'}
                          <ArrowRight size={11}/>
                          {event.newActive?'Active':'Suspended'}
                        </span>
                        <span>Administrator <span className="au-od-sku">{event.actorId}</span></span>
                      </div>
                      {event.reason && <p className="au-od-event-reason">{event.reason}</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {audit && (
            <div className="au-cd-card-foot">
              <PaginationBar page={auditPage} total={audit.total} label="events" onPageChange={setAuditPage}/>
            </div>
          )}
        </section>
      </>}
    </div>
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
