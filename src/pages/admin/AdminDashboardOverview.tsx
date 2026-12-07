import { Link } from 'react-router-dom';
import { useLoad } from '../../features/checkout/Orders';
import { formatPrice } from '../../lib/utils';
import { AdminButton, PageHeading, Panel } from './AdminUi';
type Data={customers:Record<string,number>;products:Record<string,number>;orders:Record<string,number>;payments:Record<string,number>;refunds:Record<string,number>;recent:{_id:string;status:string;paymentStatus:string;createdAt:string}[]};
export function AdminDashboardOverview(){
 const {data,error,reload}=useLoad<Data>('/api/admin/overview');
 const value=(row:Record<string,number>,key:string)=>row[key]??0;
 return <div className="au-stack"><PageHeading title="Your shop at a glance" description="All-time operational totals from the shop database."/>
 {error&&<p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data&&!error&&<p>Loading overview…</p>}
 {data&&<><div className="au-grid-4">{[
 ['Customers',value(data.customers,'total'),'Customer-role accounts'],['Active customers',value(data.customers,'active'),'Customer accounts marked active'],['Suspended customers',value(data.customers,'suspended'),'Customer accounts marked inactive'],
 ['Published products',value(data.products,'published'),'Non-archived products visible in the catalogue'],['Unpublished products',value(data.products,'unpublished'),'Non-archived drafts'],['Available inventory',value(data.products,'available'),'Available units on non-archived products'],['Reserved inventory',value(data.products,'reserved'),'Reserved units on non-archived products'],['Low stock',value(data.products,'low'),'Non-archived products with 1–4 available units'],['Out of stock',value(data.products,'out'),'Non-archived products with zero available units'],
 ['Orders',value(data.orders,'total'),'All orders, including cancelled orders'],['Pending payment',value(data.orders,'pending'),'Orders awaiting payment'],['Awaiting fulfilment',value(data.orders,'fulfilment'),'Confirmed or processing orders'],
 ['Captured payments',formatPrice(value(data.payments,'amount')/100),'Matched captured INR payments; ambiguous orders excluded'],['Processed refunds',formatPrice(value(data.refunds,'amount')/100),'Matched processed INR refunds, shown separately'],
 ].map(([title,amount,hint])=><div className="au-panel" key={String(title)}><span>{title}</span><div className="au-stat">{amount}</div><p className="au-muted text-xs">{hint}</p></div>)}</div>
 <p className="au-muted">Excluded from financial totals: {value(data.payments,'excluded')} captured payment records and {value(data.refunds,'excluded')} processed refunds with incomplete or conflicting matching information. <Link className="au-link" to="/admin/payment-exceptions">Review payment exceptions</Link>.</p>
 <Panel title="Recent orders">{data.recent.length===0&&<p>No orders yet.</p>}{data.recent.map(o=><Link className="au-activity" key={o._id} to={`/admin/orders?order=${encodeURIComponent(o._id)}`}><span>{o._id}<small>{new Date(o.createdAt).toLocaleString()}</small></span><span>{o.status} · payment {o.paymentStatus}</span></Link>)}</Panel></>}
 </div>;
}
