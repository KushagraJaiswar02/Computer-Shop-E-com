import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLoad } from '../../features/checkout/Orders';
import { AdminButton, PageHeading } from './AdminUi';
type Event={id:string;type:string;action:string;entityId:string;actorId?:string;at:string;linkedOrder?:boolean};
export function AdminHistoryPage(){
 const [page,setPage]=useState(1),[type,setType]=useState(''),[actor,setActor]=useState(''),[entity,setEntity]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const params=new URLSearchParams({page:String(page),limit:'20'}); if(type)params.set('type',type);if(actor.trim())params.set('actor',actor.trim());if(entity.trim())params.set('entity',entity.trim());if(from)params.set('from',from);if(to)params.set('to',to);
 const {data,error,reload}=useLoad<{events:Event[];total:number}>(`/api/admin/activity?${params}`);
 const set=(fn:(v:string)=>void,v:string)=>{fn(v);setPage(1);};
 return <div className="au-stack"><PageHeading title="History" description="Recorded catalogue, stock, order, payment and customer-security events. Dates use UTC; historical events are limited to existing records."/>
 <div className="au-toolbar"><select aria-label="Event type" value={type} onChange={e=>set(setType,e.target.value)}><option value="">All events</option>{['product','inventory','order','payment','customer'].map(v=><option key={v}>{v}</option>)}</select><input aria-label="Administrator ID" placeholder="Exact actor ID" value={actor} onChange={e=>set(setActor,e.target.value)}/><input aria-label="Entity ID" placeholder="Exact entity ID" value={entity} onChange={e=>set(setEntity,e.target.value)}/><label>From <input type="date" value={from} onChange={e=>set(setFrom,e.target.value)}/></label><label>To <input type="date" value={to} onChange={e=>set(setTo,e.target.value)}/></label></div>
 {error&&<p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!data&&!error&&<p>Loading activity…</p>}{data?.events.length===0&&<p>No activity matches these filters.</p>}
 {data?.events.map(e=><div className="au-panel" key={`${e.type}-${e.id}`}><strong>{e.action.replace(/[._]/g,' ')}</strong><p>{e.type} · {new Date(e.at).toLocaleString()} · Actor: {e.actorId||'Not recorded'}</p><p>Entity: {e.entityId} {e.type==='product'||e.type==='inventory'?<Link className="au-link" to={`/admin/inventory/${encodeURIComponent(e.entityId)}`}>View product</Link>:e.type==='order'||(e.type==='payment'&&e.linkedOrder!==false)?<Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(e.entityId)}`}>View order</Link>:e.type==='customer'?<Link className="au-link" to={`/admin/customers?customer=${encodeURIComponent(e.entityId)}`}>View customer</Link>:null}</p></div>)}
 {data&&<div className="au-pagination"><span>{data.total} events · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>}</div>;
}
