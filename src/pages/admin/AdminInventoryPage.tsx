import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useLoad } from '../../features/checkout/Orders';
import { AdminButton, Field, PageHeading, Panel } from './AdminUi';

type Product = { id:string; name:string; sku:string; brandName:string; categoryName?:string; subcategoryName?:string;
  images:string[]; stock:number; reserved:number; archived:boolean; inventoryUpdatedAt:string|null };
type Category = { id:string; name:string; subcategories:Category[] };
type Movement = { id:string; action:string; sku:string|null; delta:number|null; reservedDelta:number|null; reason:string|null;
  actorId:string; actorRole:string|null; orderId:string|null; at:string; previousAvailable:number|null; newAvailable:number|null;
  previousReserved:number|null; newReserved:number|null };
const errorText = (error:unknown) => error instanceof Error ? error.message : 'The request failed.';
const stockLabel = (stock:number) => stock === 0 ? 'Out of stock' : stock < 5 ? 'Low stock' : 'In stock';
const productPath = (id:string) => `/api/admin/products/${encodeURIComponent(id)}` as const;

export function AdminInventoryPage() {
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[category,setCategory]=useState(''),[subcategory,setSubcategory]=useState(''),
    [stock,setStock]=useState(''),[sort,setSort]=useState('stock-asc'),[page,setPage]=useState(1);
  const {data:taxonomy,error:categoryError,reload:retryCategories}=useLoad<{categories:Category[]}>('/api/categories');
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(timer);},[search]);
  const params=new URLSearchParams({page:String(page),limit:'20',sort});
  if(query)params.set('q',query); if(category)params.set('category',category); if(subcategory)params.set('subcategory',subcategory); if(stock)params.set('stock',stock);
  const {data,error,reload}=useLoad<{products:Product[];total:number}>(`/api/admin/products?${params}`);
  const categories=taxonomy?.categories ?? [];
  return <div className="au-stack"><PageHeading title="Inventory" description="Available units exclude units reserved for pending orders. Low stock is one to four available units."/>
    <div className="au-toolbar"><label className="au-search"><input aria-label="Search inventory" placeholder="Product name or SKU" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <select aria-label="Category" value={category} onChange={e=>{setCategory(e.target.value);setSubcategory('');setPage(1);}}><option value="">All categories</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Subcategory" value={subcategory} onChange={e=>{setSubcategory(e.target.value);setPage(1);}}><option value="">All subcategories</option>{categories.find(c=>c.id===category)?.subcategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Stock status" value={stock} onChange={e=>{setStock(e.target.value);setPage(1);}}><option value="">All stock</option><option value="in">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select>
      <select aria-label="Sort inventory" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="stock-asc">Lowest available first</option><option value="stock-desc">Highest available first</option><option value="newest">Newest products</option></select></div>
    {categoryError && <p role="alert">{categoryError} <AdminButton onClick={retryCategories}>Retry categories</AdminButton></p>}
    {error && <p role="alert">{error} <AdminButton onClick={reload}>Retry</AdminButton></p>}
    {!data && !error && <p role="status">Loading inventory…</p>}{data && data.products.length===0 && <p>No products match these filters.</p>}
    {!!data?.products.length && <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Product</th><th>Category</th><th>Available</th><th>Reserved</th><th>Physical</th><th>Status</th><th>Last movement</th><th>Details</th></tr></thead><tbody>{data.products.map(p=><tr key={p.id}>
      <td data-label="Product"><div className="au-product">{p.images?.[0] && <img src={p.images[0]} alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}<div><strong>{p.name}</strong><small>{p.sku} · {p.brandName}</small></div></div></td>
      <td data-label="Category">{p.categoryName} {p.subcategoryName && ` / ${p.subcategoryName}`}</td><td data-label="Available">{p.stock}</td><td data-label="Reserved">{p.reserved}</td><td data-label="Physical">{p.stock+p.reserved}</td>
      <td data-label="Status">{stockLabel(p.stock)}{p.archived && ' · Archived'}</td><td data-label="Last movement">{p.inventoryUpdatedAt ? new Date(p.inventoryUpdatedAt).toLocaleString() : 'Not recorded'}</td>
      <td data-label="Details"><Link className="au-link" to={`/admin/inventory/${encodeURIComponent(p.id)}`}>View inventory</Link></td></tr>)}</tbody></table></div>}
    {data && <div className="au-pagination"><span>{data.total} products · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>}
  </div>;
}

type Request = { adjustmentId:string; delta:number; reason:string };
export function AdminInventoryDetailPage() {
  const {id=''}=useParams(); const path=productPath(id);
  const [page,setPage]=useState(1),[direction,setDirection]=useState(''),[quantity,setQuantity]=useState(''),[reason,setReason]=useState('');
  const [pending,setPending]=useState<Request|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const lock=useRef(false);
  const {data,error:loadError,reload}=useLoad<{product:Product}>(path);
  const {data:history,error:historyError,reload:reloadHistory}=useLoad<{events:Movement[];total:number}>(`${path}/stock/history?page=${page}&limit=20`);
  async function submit(event:React.FormEvent) {
    event.preventDefault(); if(lock.current)return;
    let request=pending;
    if(!request) {
      const amount=Number(quantity);
      if(!/^\d+$/.test(quantity) || !Number.isSafeInteger(amount) || amount<1 || amount>1000000 || !reason || !direction) {setError('Choose an adjustment type and reason, and enter a whole quantity from 1 to 1,000,000.');return;}
      request={adjustmentId:crypto.randomUUID(),delta:direction==='add' ? amount : -amount,reason};
      setPending(request);
    }
    lock.current=true;setBusy(true);setError('');
    try {
      const result=await api<{stock:number}>(`${path}/stock`,'POST',request);
      setPending(null);setQuantity('');setReason('');setDirection('');setNotice(`Adjustment recorded. Available stock is ${result.stock}.`);reload();reloadHistory();
    } catch(e) {setError(errorText(e));reload();reloadHistory();} finally {lock.current=false;setBusy(false);}
  }
  const product=data?.product;
  return <div className="au-stack"><Link className="au-link" to="/admin/inventory">← All inventory</Link><PageHeading title={product?.name ?? 'Inventory details'} description={product ? `${product.sku} · ${product.brandName}` : undefined}/>
    {loadError && <p role="alert">{loadError} <AdminButton onClick={reload}>Retry</AdminButton></p>}{!product && !loadError && <p>Loading inventory…</p>}
    {product && <><Panel title="Stock"><div className="au-product">{product.images?.[0] && <img src={product.images[0]} alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}<p>{product.categoryName}{product.subcategoryName && ` / ${product.subcategoryName}`}</p></div><p>{product.stock} available · {product.reserved} reserved · {product.stock+product.reserved} physical</p><p>{stockLabel(product.stock)} · Low stock threshold: fewer than 5 available units</p><p>Last recorded movement: {product.inventoryUpdatedAt ? new Date(product.inventoryUpdatedAt).toLocaleString() : 'Not recorded'}</p></Panel>
      <Panel title="Adjust available stock">{product.archived ? <p>Archived products cannot be adjusted.</p> : <form onSubmit={submit} className="au-stack">
        <Field label="Adjustment type"><select disabled={!!pending || busy} value={direction} onChange={e=>setDirection(e.target.value)}><option value="">Choose a type</option><option value="add">Add stock</option><option value="remove">Remove stock</option></select></Field>
        <Field label="Quantity"><input disabled={!!pending || busy} inputMode="numeric" value={quantity} onChange={e=>setQuantity(e.target.value)}/></Field>
        <Field label="Reason"><select disabled={!!pending || busy} value={reason} onChange={e=>setReason(e.target.value)}><option value="">Choose a reason</option><option value="delivery">Delivery</option><option value="correction">Inventory correction</option><option value="damage">Damage</option><option value="return">Return</option></select></Field>
        {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{pending && <p>Retry uses the same adjustment ID. Check the latest stock and history before discarding this request.</p>}
        <div className="au-actions"><button className="au-button primary" disabled={busy} type="submit">{busy ? 'Saving…' : pending ? 'Retry adjustment' : 'Save adjustment'}</button>{pending && <AdminButton disabled={busy} onClick={()=>{setPending(null);setError('');}}>Discard pending request</AdminButton>}</div>
      </form>}</Panel></>}
    <Panel title="Inventory movement history">{historyError && <p role="alert">{historyError} <AdminButton onClick={reloadHistory}>Retry</AdminButton></p>}{!history && !historyError && <p>Loading history…</p>}{history?.events.length===0 && <p>No recorded movements.</p>}
      {history?.events.map(event=><div key={event.id} className="au-panel"><strong>{event.action}</strong> · {new Date(event.at).toLocaleString()}<p>Event {event.id} · SKU {event.sku ?? 'not recorded'}</p>
        <p>Available {event.previousAvailable ?? '—'} → {event.newAvailable ?? '—'} · Reserved {event.previousReserved ?? '—'} → {event.newReserved ?? '—'}</p>
        <p>Change {event.delta ?? '—'} available, {event.reservedDelta ?? '—'} reserved · {event.reason ?? 'Reason not recorded'}</p>
        <p>Actor {event.actorId} ({event.actorRole ?? 'role not recorded'}){event.orderId && <> · Order <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(event.orderId)}`}>{event.orderId}</Link></>}</p></div>)}
      {history && <div className="au-pagination"><span>{history.total} movements · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=history.total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>}
    </Panel></div>;
}
