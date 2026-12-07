import { useRef, useState } from 'react';
import { useLoad } from '../../features/checkout/Orders';
import { api } from '../../services/api';
import { AdminButton, PageHeading } from './AdminUi';
type Product={id:string;name:string;sku:string;stock:number;reserved:number};
export function AdminArchivePage(){
 const [page,setPage]=useState(1),[busy,setBusy]=useState(''),[notice,setNotice]=useState(''),[failure,setFailure]=useState('');const lock=useRef(false);
 const {data,error,reload}=useLoad<{products:Product[];total:number}>(`/api/admin/products?publication=archived&page=${page}&limit=20`);
 async function restore(p:Product){if(lock.current||!window.confirm(`Restore ${p.name} as an unpublished draft?`))return;lock.current=true;setBusy(p.id);setFailure('');setNotice('');try{await api(`/api/admin/products/${encodeURIComponent(p.id)}/restore`,'POST',{});setNotice('Product restored as an unpublished draft.');reload();}catch(e){setFailure(e instanceof Error?e.message:'Could not restore product.');}finally{lock.current=false;setBusy('');}}
 return <div className="au-stack"><PageHeading title="Archive" description="Archived products are hidden from the shop. Restored products remain unpublished."/>{notice&&<p role="status">{notice}</p>}{(error||failure)&&<p role="alert">{error||failure} {error&&<AdminButton onClick={reload}>Retry</AdminButton>}</p>}{!data&&!error&&<p>Loading archive…</p>}{data?.products.length===0&&<p>No archived products.</p>}
 {data?.products.map(p=><div className="au-panel au-activity" key={p.id}><div><strong>{p.name}</strong><small>{p.sku} · Available {p.stock} · Reserved {p.reserved}</small></div><AdminButton disabled={!!busy} onClick={()=>restore(p)}>{busy===p.id?'Restoring…':'Restore product'}</AdminButton></div>)}
 {data&&<div className="au-pagination"><span>{data.total} products · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>}</div>;
}
