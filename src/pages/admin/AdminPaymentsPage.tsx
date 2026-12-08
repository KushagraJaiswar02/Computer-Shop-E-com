import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { amount, useLoad } from '../../features/checkout/Orders';
import { providerPaymentLabel, refundLabel } from '../../features/checkout/paymentLabels';
import { AdminButton, AdminModal, Badge, PageHeading, Panel } from './AdminUi';

type OrderInfo={id?:string;status?:string;paymentStatus?:string;customerName?:string;customerEmail?:string};
type Refund={orderId:string;paymentId:string;amount:number;status:string;providerRefundId?:string;createdAt:string;updatedAt:string;lastFailureAt?:string;reason?:string;order?:OrderInfo};
type Attempt={id?:string;_id?:string;internalPaymentId?:string;status?:string;providerStatus?:string;amountMinor?:number;currency?:string;createdAt?:string;updatedAt?:string;verifiedAt?:string;failureCode?:string};
type Binding={orderId:string;provider:string;providerOrderId?:string;amountMinor:number;currency:string;createdAt:string;updatedAt:string};
type PaymentRow={binding:Binding;attempt?:Attempt;order?:OrderInfo;refund?:Refund;paymentState:string};
type Detail={binding:{_id:string;provider:string;providerOrderId?:string;amountMinor:number;currency:string;createdAt:string;updatedAt:string};attempts:Attempt[];refund?:Refund;order?:OrderInfo|null;
  events:{_id:string;status:string;createdAt:string;updatedAt:string;tries:number;event:{status:string;providerPaymentId?:string;providerOrderId?:string;refundId?:string;occurredAtSeconds?:number}}[]};
type Exception={kind:string;paymentId?:string;orderId:string;providerOrderId?:string;status:string;providerStatus?:string;updatedAt:string;issues:string[];orderStatus?:string;orderPaymentStatus?:string;refundStatus?:string};
const fmt=(value?:string)=>value ? new Date(value).toLocaleString() : 'Not recorded';
const label=(value:string)=>value.replace(/_/g,' ');
const issueText:Record<string,string>={missing_order:'Associated shop order is missing',missing_binding:'Provider order binding is missing',
  amount_or_currency_mismatch:'Payment and order amount or currency differ',provider_order_mismatch:'Provider order identifiers differ',
  reconciliation_required:'Payment requires reconciliation',outcome_pending_investigation:'Payment processing needs investigation',
  capture_order_needs_investigation:'Captured payment and order state need investigation',payment_order_status_mismatch:'Paid payment and order payment status differ',
  refund_missing_payment:'Refund has no matching payment record',refund_payment_mismatch:'Refund and payment records differ',refund_needs_followup:'Refund needs follow-up',
  provider_check_error:'The provider lookup failed. The payment outcome is unconfirmed.',
  provider_check_mismatch:'Provider records did not match the shop payment details.',
  provider_check_unresolved:'The provider lookup did not establish a final payment outcome.'};
const confirmedIssues=new Set(['missing_order','missing_binding','amount_or_currency_mismatch','provider_order_mismatch','refund_missing_payment','refund_payment_mismatch']);
const issueDescription=(kind:string,issue:string) => kind==='binding' && issue==='missing_order'
  ? 'The binding has no matching shop order or recorded attempt.'
  : Object.prototype.hasOwnProperty.call(issueText,issue) ? issueText[issue] : 'Unrecognized check result. Review the technical code.';
const eventProcessing=(status:string) => status==='retry' ? 'Needs retry' : status==='pending' ? 'Waiting to be handled' : status==='done' ? 'Handled' : 'Unrecognized processing status';

function PaymentDetail({id,close}:{id:string;close:()=>void}) {
  const {data,error,reload}=useLoad<Detail>(`/api/admin/payments/${encodeURIComponent(id)}`);
  return <AdminModal title={`Payment for order ${id}`} onClose={close} wide>
    {error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !error && <p role="status">Loading payment…</p>}
    {data && <div className="au-stack"><Panel title="Provider order"><p>{data.binding.provider} · {data.binding.providerOrderId ?? 'Not assigned'}</p>
      <p>{amount(data.binding.amountMinor)} {data.binding.currency} · Created {fmt(data.binding.createdAt)} · Updated {fmt(data.binding.updatedAt)}</p>
      <p>Shop order {data.order ? <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(id)}`}>{id}</Link> : 'not found'}</p>
      {data.order && <p>{data.order.customerName ?? 'Customer unavailable'} · {data.order.customerEmail ?? 'Email unavailable'} · Order {data.order.status} · Order payment {data.order.paymentStatus}</p>}</Panel>
      <Panel title="Payment attempts">{data.attempts.length ? data.attempts.map(attempt=><div className="au-panel" key={attempt._id}><p>Internal {attempt.internalPaymentId ?? 'Not recorded'} · Razorpay {attempt._id}</p>
        <p>{amount(attempt.amountMinor ?? 0)} {attempt.currency} · Shop record {attempt.status} · {providerPaymentLabel(attempt.providerStatus)}</p>
        <p>Created {fmt(attempt.createdAt)} · Updated {fmt(attempt.updatedAt)} · Verified {fmt(attempt.verifiedAt)}{attempt.failureCode && ` · Failure ${attempt.failureCode}`}</p></div>) : <p>No payment attempt recorded.</p>}<small>Up to 100 recent attempts are shown.</small></Panel>
      <Panel title="Refund">{data.refund ? <><p>{amount(data.refund.amount)} · {refundLabel(data.refund.status,data.refund.lastFailureAt)} · Payment {data.refund.paymentId}</p><p>Razorpay refund {data.refund.providerRefundId ?? 'Not assigned'} · Created {fmt(data.refund.createdAt)} · Updated {fmt(data.refund.updatedAt)}</p></> : <p>No refund record.</p>}</Panel>
      <Panel title="Webhook events">{data.events.length ? data.events.map(event=><div className="au-panel" key={event._id}><p>{event._id} · Event {event.event.status} · {eventProcessing(event.status)}</p><p>Payment {event.event.providerPaymentId ?? 'Not recorded'} · Refund {event.event.refundId ?? 'Not recorded'} · Occurred {event.event.occurredAtSeconds === undefined ? 'Not recorded' : new Date(event.event.occurredAtSeconds*1000).toLocaleString()} · Received {fmt(event.createdAt)} · Attempts {event.tries}</p></div>) : <p>No matching recorded events.</p>}<small>Up to 100 recent recorded events are shown.</small></Panel>
    </div>}
  </AdminModal>;
}
function Filters({search,setSearch,status,setStatus,from,setFrom,to,setTo,sort,setSort,statuses}:{search:string;setSearch:(v:string)=>void;status:string;setStatus:(v:string)=>void;from:string;setFrom:(v:string)=>void;to:string;setTo:(v:string)=>void;sort:string;setSort:(v:string)=>void;statuses:string[]}) {
  return <div className="au-toolbar"><label className="au-search"><input aria-label="Search records" placeholder="Search order or provider ID" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <select aria-label="Status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s} value={s}>{label(s)}</option>)}</select>
    <label>From <input aria-label="From date (UTC)" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To <input aria-label="To date (UTC)" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
    <select aria-label="Sort records" value={sort} onChange={e=>setSort(e.target.value)}><option value="date-desc">Newest first</option><option value="date-asc">Oldest first</option><option value="amount-desc">Highest amount</option><option value="amount-asc">Lowest amount</option></select></div>;
}
function useFilters() {
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[status,setStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[sort,setSort]=useState('date-desc'),[page,setPage]=useState(1);
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(timer);},[search]);
  const update=(setter:(v:string)=>void)=>(value:string)=>{setter(value);setPage(1);};
  const params=new URLSearchParams({page:String(page),limit:'20',sort});if(query)params.set('q',query);if(status)params.set('status',status);if(from)params.set('from',from);if(to)params.set('to',to);
  return {params,page,setPage,props:{search,setSearch,status,setStatus:update(setStatus),from,setFrom:update(setFrom),to,setTo:update(setTo),sort,setSort:update(setSort)}};
}
function Pagination({page,total,setPage}:{page:number;total:number;setPage:(p:number)=>void}) {
  return <div className="au-pagination"><span>{total} records · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>;
}
export function AdminPaymentsPage() {
  const filters=useFilters(),[params,setParams]=useSearchParams();
  const {data,error,reload}=useLoad<{payments:PaymentRow[];total:number}>(`/api/admin/payments?${filters.params}`);
  const selected=params.get('order');
  return <div className="au-stack"><PageHeading title="Payments" description="Provider order bindings and recorded payment attempts."/><Filters {...filters.props} statuses={['pending','processing','paid','failed','reconciliation']}/>
    {error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !error && <p>Loading payments…</p>}{data && !data.payments.length && <p>No matching payments.</p>}
    {!!data?.payments.length && <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Order and customer</th><th>Amount</th><th>Provider IDs</th><th>Payment</th><th>Order</th><th>Order refund</th><th>Created</th><th>Details</th></tr></thead><tbody>{data.payments.map(row=><tr key={`${row.binding.orderId}:${row.attempt?.id ?? 'pending'}`}>
      <td data-label="Order">{row.binding.orderId}<br/>{row.order?.customerName ?? 'Customer unavailable'}<br/>{row.order?.customerEmail ?? 'Email unavailable'}</td><td data-label="Amount">{amount(row.attempt?.amountMinor ?? row.binding.amountMinor)} {row.binding.currency}</td>
      <td data-label="Provider">{row.binding.provider}<br/>{row.binding.providerOrderId ?? 'Order pending'}<br/>{row.attempt?.id ?? 'No payment ID'}</td><td data-label="Payment"><Badge>{label(row.paymentState)}</Badge><br/>{providerPaymentLabel(row.attempt?.providerStatus)}</td>
      <td data-label="Order status">{row.order?.status ?? 'Order unavailable'} · {row.order?.paymentStatus ?? 'Payment status unavailable'}</td><td data-label="Order refund">{row.refund ? refundLabel(row.refund.status,row.refund.lastFailureAt) : 'None recorded'}{row.refund?.paymentId && <> · {row.refund.paymentId}</>}</td><td data-label="Created">{fmt(row.attempt?.createdAt ?? row.binding.createdAt)}</td>
      <td data-label="Details"><AdminButton onClick={()=>setParams({order:row.binding.orderId})}>View payment</AdminButton></td></tr>)}</tbody></table></div>}
    {data && <Pagination page={filters.page} total={data.total} setPage={filters.setPage}/>}{selected && <PaymentDetail id={selected} close={()=>setParams({})}/>}
  </div>;
}
export function AdminRefundsPage() {
  const filters=useFilters(),[selected,setSelected]=useState<Refund|null>(null);
  const {data,error,reload}=useLoad<{refunds:Refund[];total:number}>(`/api/admin/refunds?${filters.params}`);
  return <div className="au-stack"><PageHeading title="Refunds" description="Full refunds queued by eligible cancellations or returns."/><Filters {...filters.props} statuses={['requested','pending','processed','failed']}/>
    {error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !error && <p>Loading refunds…</p>}{data && !data.refunds.length && <p>No matching refunds.</p>}
    {!!data?.refunds.length && <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Order</th><th>Payment</th><th>Refund</th><th>Amount</th><th>Status</th><th>Created</th><th>Details</th></tr></thead><tbody>{data.refunds.map(refund=><tr key={refund.orderId}>
      <td data-label="Order">{refund.orderId}<br/>{refund.order?.customerName ?? 'Customer unavailable'}</td><td data-label="Payment">{refund.paymentId}</td><td data-label="Refund">{refund.providerRefundId ?? 'Not assigned'}</td><td data-label="Amount">{amount(refund.amount)} INR</td><td data-label="Status"><Badge>{refundLabel(refund.status,refund.lastFailureAt)}</Badge></td><td data-label="Created">{fmt(refund.createdAt)}</td><td data-label="Details"><AdminButton onClick={()=>setSelected(refund)}>View refund</AdminButton></td></tr>)}</tbody></table></div>}
    {data && <Pagination page={filters.page} total={data.total} setPage={filters.setPage}/>}{selected && <AdminModal title="Refund details" onClose={()=>setSelected(null)}><div className="au-stack"><p>Order <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(selected.orderId)}`}>{selected.orderId}</Link></p>
      <p>Payment {selected.paymentId} · Razorpay refund {selected.providerRefundId ?? 'Not assigned'}</p><p>{amount(selected.amount)} INR · {refundLabel(selected.status,selected.lastFailureAt)}</p><p>Reason {selected.reason ?? 'Not recorded'} · Created {fmt(selected.createdAt)} · Updated {fmt(selected.updatedAt)}</p>
      {selected.lastFailureAt && <p>Last provider request or lookup error {fmt(selected.lastFailureAt)}</p>}
      <p>Queued refunds await processing. Only a processed server record confirms a refund. For failed or unconfirmed outcomes, compare the identifiers with Razorpay and follow the existing reconciliation process before taking further action.</p></div></AdminModal>}
  </div>;
}
export function AdminPaymentExceptionsPage() {
  const [page,setPage]=useState(1);
  const {data,error,reload}=useLoad<{exceptions:Exception[];total:number}>(`/api/admin/payment-exceptions?page=${page}&limit=20`);
  return <div className="au-stack"><PageHeading title="Payment exceptions" description="Read-only checks on stored payment and refund records. Processing and pending states require investigation."/>
    {error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data && !error && <p>Loading exceptions…</p>}{data && !data.exceptions.length && <p>No exceptions found in the checked records.</p>}
    {data?.exceptions.map((item,index)=><Panel key={`${item.kind}-${item.orderId}-${item.paymentId}-${index}`}><p><strong>{label(item.kind)}</strong> · Order {item.orderId} · Provider order {item.providerOrderId ?? 'Not recorded'} · Payment {item.paymentId ?? 'Not recorded'}</p><p>Shop record {item.status} · {providerPaymentLabel(item.providerStatus)} · Order {item.orderStatus ?? 'Unavailable'} · {item.refundStatus ? refundLabel(item.refundStatus) : 'No refund recorded'}</p>
      <ul>{item.issues.map(issue=><li key={issue}>{confirmedIssues.has(issue) && item.kind!=='binding' ? 'Recorded mismatch' : 'Investigate'} · {issueDescription(item.kind,issue)} <code>{issue}</code></li>)}</ul><p>Updated {fmt(item.updatedAt)}</p><Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(item.orderId)}`}>View order</Link></Panel>)}
    {data && !!data.exceptions.length && <p>Automatic reconciliation can retry or exhaust its check budget. These records omit the retry schedule and remaining attempts. For a persistent exception, match the stored identifiers in Razorpay and follow the existing staff reconciliation process.</p>}
    {data && <Pagination page={page} total={data.total} setPage={setPage}/>}
  </div>;
}
