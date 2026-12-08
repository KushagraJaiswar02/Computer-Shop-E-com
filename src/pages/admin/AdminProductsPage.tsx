import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../../services/api';
import { useLoad } from '../../features/checkout/Orders';
import { AdminButton, AdminModal, Badge, Field, PageHeading } from './AdminUi';

type Attribute = { name:string; value:string; group?:string };
type Product = { id:string; slug:string; name:string; sku:string; brandId:string; brandName:string; categoryId:string; categoryName?:string;
  subcategoryId:string|null; subcategoryName?:string; priceMinor:number; originalPriceMinor:number|null; stock:number; reserved:number;
  published:boolean; archived:boolean; images:string[]; attributes:Attribute[]; description:string; shortDescription:string;
  createdAt:string; updatedAt:string };
type Category = { id:string; name:string; subcategories:Category[] };
type Form = { name:string; sku:string; brandName:string; brandId:string; categoryId:string; subcategoryId:string; price:string;
  compare:string; description:string; shortDescription:string; images:string; attributes:string };
const blank:Form = {name:'',sku:'',brandName:'',brandId:'',categoryId:'',subcategoryId:'',price:'',compare:'',description:'',shortDescription:'',images:'',attributes:''};
const toForm = (p:Product):Form => ({name:p.name,sku:p.sku,brandName:p.brandName,brandId:p.brandId,categoryId:p.categoryId,
  subcategoryId:p.subcategoryId ?? '',price:(p.priceMinor/100).toFixed(2),compare:p.originalPriceMinor === null ? '' : (p.originalPriceMinor/100).toFixed(2),
  description:p.description,shortDescription:p.shortDescription,images:p.images.join('\n'),attributes:p.attributes.map(a=>`${a.name}: ${a.value}${a.group ? ` | ${a.group}` : ''}`).join('\n')});
const money = (value:string) => {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) throw new Error('Enter a valid price with at most two decimal places.');
  const [whole, fraction=''] = value.split('.'); return Number(whole)*100+Number(fraction.padEnd(2,'0'));
};
const message = (e:unknown) => e instanceof Error ? e.message : 'The request failed.';
const endpoint = (slug:string) => `/api/admin/products/${encodeURIComponent(slug)}` as const;
const publicationState = (product:Product) => product.archived ? 'Archived' : product.published ? 'Published' : 'Draft';
type Setup = {
  payload:Record<string,unknown> & {slug:string};
  stock:{adjustmentId:string;delta:number;reason:'delivery'}|null;
  publish:boolean;
  created:boolean;
};

function Editor({product,categories,onClose,onSaved,onChanged}:{product:Product|null;categories:Category[];onClose:()=>void;onSaved:(message:string)=>void;onChanged:()=>void}) {
  const initial = useMemo(()=>product ? toForm(product) : blank,[product]);
  const [form,setForm] = useState(initial), [error,setError] = useState(''), [busy,setBusy] = useState(false);
  const [initialStock,setInitialStock] = useState('0'), [publishNow,setPublishNow] = useState(false);
  const [setup,setSetup] = useState<Setup>();
  const [snapshot,setSnapshot] = useState<Product>();
  const lock = useRef(false);
  const set = (key:keyof Form,value:string) => setForm(current=>({...current,[key]:value}));
  const dirty = JSON.stringify(form)!==JSON.stringify(initial);
  function close() {
    if (busy) return;
    if (setup && !window.confirm('Leave product setup? Check this product and its stock history before making any further adjustments.')) return;
    if (!setup && dirty && !window.confirm('Discard your unsaved changes?')) return;
    onClose();
  }
  async function completeSetup(start:Setup, first=false) {
    let current=start;
    const path=endpoint(current.payload.slug);
    let step='checking the product';
    try {
      let saved:Product|undefined;
      if (!first) {
        try { saved=(await api<{product:Product}>(path,'GET',undefined,AbortSignal.timeout(20000))).product; }
        catch (e) { if (current.created || !(e instanceof ApiError) || e.status!==404) throw e; }
      }
      if (!saved) {
        step='creating the draft';
        await api('/api/admin/products','POST',current.payload,AbortSignal.timeout(20000));
        current={...current,created:true};
        setSetup(current);onChanged();
        step='checking the created draft';
        saved=(await api<{product:Product}>(path,'GET',undefined,AbortSignal.timeout(20000))).product;
      } else if (!current.created) {
        current={...current,created:true};
        setSetup(current);onChanged();
      }
      setSnapshot(saved);
      if (saved.archived) {
        setError('This product is archived. Restore it from Archive before continuing setup.');
        return;
      }
      if (current.stock) {
        step='initializing stock';
        await api(`${path}/stock`,'POST',current.stock,AbortSignal.timeout(20000));
        current={...current,stock:null};
        setSetup(current);onChanged();
        step='checking stock after the adjustment';
        saved=(await api<{product:Product}>(path,'GET',undefined,AbortSignal.timeout(20000))).product;
        setSnapshot(saved);
      }
      if (current.publish && !saved.published) {
        step='publishing the product';
        await api(`${path}/publication`,'PATCH',{published:true},AbortSignal.timeout(20000));
      }
      onSaved((current.publish || saved.published) ? 'Product created and published.' : 'Product created as a draft.');
    } catch(e) {
      setError(`Setup stopped while ${step}. ${message(e)}`);
      try {
        const {product}=await api<{product:Product}>(path,'GET',undefined,AbortSignal.timeout(20000));
        setSnapshot(product);
        if (!current.created) setSetup({...current,created:true});
        onChanged();
      } catch (lookupError) {
        setSnapshot(undefined);
        if (!current.created && step==='creating the draft' && e instanceof ApiError && [400,409].includes(e.status) &&
            lookupError instanceof ApiError && lookupError.status===404) setSetup(undefined);
        else setError(previous=>`${previous} The current product state could not be loaded. ${message(lookupError)}`);
      }
    }
  }
  async function save(event:React.FormEvent) {
    event.preventDefault(); if(lock.current)return; lock.current=true; setBusy(true); setError('');
    try {
      const priceMinor=money(form.price), originalPriceMinor=form.compare.trim() ? money(form.compare) : null;
      const images=form.images.split('\n').map(s=>s.trim()).filter(Boolean);
      const attributes:Attribute[]=form.attributes.split('\n').map(s=>s.trim()).filter(Boolean).map(line=>{
        const separator=line.indexOf(':'); if(separator<1) throw new Error('Use Name: Value for each specification.');
        const [value,group]=line.slice(separator+1).split('|').map(s=>s.trim());
        if(!value) throw new Error('Each specification needs a value.');
        return {name:line.slice(0,separator).trim(),value,...(group ? {group} : {})};
      });
      const values={name:form.name.trim(),sku:form.sku.trim(),brandName:form.brandName.trim(),brandId:form.brandId.trim(),categoryId:form.categoryId,
        subcategoryId:form.subcategoryId || null,priceMinor,originalPriceMinor,description:form.description,shortDescription:form.shortDescription,images,attributes};
      if(product) {
        const previous=toForm(product); const patch:Record<string,unknown>={};
        const fields:Record<keyof Form,keyof typeof values>={name:'name',sku:'sku',brandName:'brandName',brandId:'brandId',categoryId:'categoryId',subcategoryId:'subcategoryId',price:'priceMinor',compare:'originalPriceMinor',description:'description',shortDescription:'shortDescription',images:'images',attributes:'attributes'};
        for(const key of Object.keys(fields) as (keyof Form)[]) if(form[key]!==previous[key]) patch[fields[key]]=values[fields[key]];
        if(!Object.keys(patch).length) { onClose(); return; }
        await api(endpoint(product.slug),'PATCH',{...patch,expectedUpdatedAt:product.updatedAt});
        onSaved('Product updated.');
      } else {
        if (!/^\d+$/.test(initialStock) || Number(initialStock)>1000000) throw new Error('Initial stock must be a whole number from 0 to 1,000,000.');
        const base=form.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,70).replace(/^-|-$/g,'') || 'product';
        const slug=base+'-'+crypto.randomUUID().slice(0,8);
        const planned:Setup={payload:{slug,...values},created:false,publish:publishNow,
          stock:Number(initialStock)>0 ? {adjustmentId:crypto.randomUUID(),delta:Number(initialStock),reason:'delivery'} : null};
        setSetup(planned);
        await completeSetup(planned,true);
      }
    } catch(e) { setError(message(e)); } finally { lock.current=false; setBusy(false); }
  }
  async function resume() {
    if (!setup || lock.current) return;
    lock.current=true;setBusy(true);setError('');
    try { await completeSetup(setup); } finally { lock.current=false;setBusy(false); }
  }
  if (setup) return <AdminModal title="Product setup" onClose={close}>
    <p role="status">{setup.created ? 'Product created.' : 'Checking product creation.'} Product ID: {setup.payload.slug}</p>
    {snapshot && <p>{publicationState(snapshot)} · {snapshot.stock} available · {snapshot.reserved} reserved</p>}
    {setup.stock && <p>Initial stock is unconfirmed. Continuing uses the same adjustment ID, even if the previous request reached the server.</p>}
    {Number(initialStock)>0 && !setup.stock && <p>Initial stock adjustment recorded.</p>}
    {setup.publish && !snapshot?.published && <p>Publication is unconfirmed.</p>}
    {error && <p role="alert" className="au-error">{error}</p>}
    <div className="au-actions">
      <AdminButton variant="primary" disabled={busy || snapshot?.archived} onClick={()=>void resume()}>{busy ? 'Setting up…' : 'Continue setup'}</AdminButton>
      <AdminButton disabled={busy} onClick={close}>Close setup</AdminButton>
    </div>
  </AdminModal>;
  const category=categories.find(c=>c.id===form.categoryId);
  return <AdminModal title={product ? 'Edit product' : 'Add product'} onClose={close} wide><form onSubmit={save} className="au-stack">
    <div className="au-grid-2"><Field label="Product name"><input required maxLength={180} value={form.name} onChange={e=>set('name',e.target.value)}/></Field>
    <Field label="SKU"><input required maxLength={80} value={form.sku} onChange={e=>set('sku',e.target.value)}/></Field>
    <Field label="Brand name"><input required value={form.brandName} onChange={e=>set('brandName',e.target.value)}/></Field>
    <Field label="Brand identifier" help="Lowercase letters, numbers and hyphens."><input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.brandId} onChange={e=>set('brandId',e.target.value)}/></Field>
    <Field label="Category"><select required value={form.categoryId} onChange={e=>setForm(current=>({...current,categoryId:e.target.value,subcategoryId:''}))}><option value="">Choose category</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></Field>
    <Field label="Subcategory"><select value={form.subcategoryId} onChange={e=>set('subcategoryId',e.target.value)}><option value="">None</option>{category?.subcategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
    <Field label="Selling price (₹)"><input required inputMode="decimal" value={form.price} onChange={e=>set('price',e.target.value)}/></Field>
    <Field label="Compare-at price (₹)"><input inputMode="decimal" value={form.compare} onChange={e=>set('compare',e.target.value)}/></Field></div>
    <Field label="Short description"><textarea value={form.shortDescription} onChange={e=>set('shortDescription',e.target.value)}/></Field>
    <Field label="Description"><textarea rows={4} value={form.description} onChange={e=>set('description',e.target.value)}/></Field>
    <Field label="Image URLs" help="One HTTPS URL or site-relative path per line."><textarea rows={3} value={form.images} onChange={e=>set('images',e.target.value)}/></Field>
    <Field label="Specifications" help="One per line, in the form Name: Value. Optionally add | Group."><textarea rows={4} value={form.attributes} onChange={e=>set('attributes',e.target.value)}/></Field>
    {!product && <><Field label="Initial stock"><input inputMode="numeric" value={initialStock} onChange={e=>setInitialStock(e.target.value)}/></Field><label><input type="checkbox" checked={publishNow} onChange={e=>setPublishNow(e.target.checked)}/> Publish after creation</label></>}
    {error && <p role="alert" className="au-error">{error}</p>}
    <div className="au-actions"><button type="submit" className="au-button primary" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save product'}</button><AdminButton disabled={busy} onClick={close}>Cancel</AdminButton></div>
  </form></AdminModal>;
}

export function AdminProductsPage() {
  const [routeParams,setRouteParams]=useSearchParams();
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[category,setCategory]=useState(''),[subcategory,setSubcategory]=useState(''),
    [publication,setPublication]=useState(''),[stock,setStock]=useState(''),[sort,setSort]=useState('newest'),[page,setPage]=useState(1);
  const [editor,setEditor]=useState<Product|null|undefined>(undefined),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{ if(routeParams.get('action')==='add') { setEditor(null); const next=new URLSearchParams(routeParams); next.delete('action'); setRouteParams(next,{replace:true}); } },[routeParams,setRouteParams]);
  const {data:taxonomy,error:categoryError,reload:reloadCategories}=useLoad<{categories:Category[]}>('/api/categories');
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(timer);},[search]);
  const params=new URLSearchParams({page:String(page),limit:'20',sort});
  if(query)params.set('q',query); if(category)params.set('category',category); if(subcategory)params.set('subcategory',subcategory);
  if(publication)params.set('publication',publication); if(stock)params.set('stock',stock);
  const {data,error:loadError,reload}=useLoad<{products:Product[];total:number}>(`/api/admin/products?${params}`);
  const categories=taxonomy?.categories ?? [];
  async function edit(product:Product) {
    setError(''); setBusy(true);
    try { const result=await api<{product:Product}>(endpoint(product.slug)); setEditor(result.product); }
    catch(e){setError(message(e));reload();} finally{setBusy(false);}
  }
  async function action(product:Product,archive=false) {
    if(busy || (archive && !window.confirm(`Archive ${product.name}?`)))return;
    setBusy(true);setError('');
    try { await api(archive ? endpoint(product.slug) : `${endpoint(product.slug)}/publication`,archive ? 'DELETE' : 'PATCH',archive ? {} : {published:!product.published});
      setNotice(archive ? 'Product archived.' : product.published ? 'Product unpublished.' : 'Product published.'); reload();
    } catch(e){setError(message(e));reload();} finally{setBusy(false);}
  }
  return <div className="au-stack"><PageHeading title="All products" description="Manage products in the shop catalogue." action={<AdminButton variant="primary" disabled={!taxonomy} onClick={()=>setEditor(null)}>Add product</AdminButton>}/>
    <div className="au-toolbar"><label className="au-search"><input aria-label="Search products" placeholder="Search products or SKU" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <select aria-label="Category" value={category} onChange={e=>{setCategory(e.target.value);setSubcategory('');setPage(1);}}><option value="">All categories</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Subcategory" value={subcategory} onChange={e=>{setSubcategory(e.target.value);setPage(1);}}><option value="">All subcategories</option>{categories.find(c=>c.id===category)?.subcategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select aria-label="Publication" value={publication} onChange={e=>{setPublication(e.target.value);setPage(1);}}><option value="">All publication states</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select>
      <select aria-label="Stock" value={stock} onChange={e=>{setStock(e.target.value);setPage(1);}}><option value="">All stock</option><option value="in">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select>
      <select aria-label="Sort" value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="newest">Newest</option><option value="price-asc">Price low to high</option><option value="price-desc">Price high to low</option><option value="featured">Featured</option></select></div>
    {categoryError && <p role="alert">{categoryError} <AdminButton onClick={reloadCategories}>Retry categories</AdminButton></p>}
    {(loadError || error) && <p role="alert">{loadError || error} <AdminButton onClick={()=>{setError('');reload();}}>Retry</AdminButton></p>}{notice && <p role="status">{notice}</p>}
    {!data && !loadError && <p role="status">Loading products…</p>}{data && !data.products.length && <p>No products match these filters.</p>}
    {!!data?.products.length && <div className="au-table-wrap"><table className="au-table"><thead><tr><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{data.products.map(p=><tr key={p.id}>
      <td data-label="Product"><div className="au-product">{p.images[0] && <img src={p.images[0]} alt="" onError={e=>{e.currentTarget.hidden=true;}}/>}<div><strong>{p.name}</strong><small>{p.sku} · {p.brandName}</small></div></div></td>
      <td data-label="Category">{p.categoryName} {p.subcategoryName && <> / {p.subcategoryName}</>}</td><td data-label="Price">₹{(p.priceMinor/100).toLocaleString('en-IN',{minimumFractionDigits:2})}</td>
      <td data-label="Stock">{p.stock} available<br/>{p.reserved} reserved</td><td data-label="Status"><Badge>{p.archived ? 'Archived' : p.published ? 'Published' : 'Draft'}</Badge></td>
      <td data-label="Created">{new Date(p.createdAt).toLocaleDateString()}</td><td data-label="Actions"><div className="au-actions">{!p.archived && <><AdminButton disabled={busy} onClick={()=>void edit(p)}>Edit</AdminButton><AdminButton disabled={busy} onClick={()=>void action(p)}>{p.published ? 'Unpublish' : 'Publish'}</AdminButton><AdminButton disabled={busy} onClick={()=>void action(p,true)}>Archive</AdminButton></>}</div></td>
    </tr>)}</tbody></table></div>}
    {data && <div className="au-pagination"><span>{data.total} products · Page {page}</span><div><AdminButton disabled={page===1} onClick={()=>setPage(page-1)}>Previous</AdminButton><AdminButton disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Next</AdminButton></div></div>}
    {editor!==undefined && <Editor product={editor} categories={categories} onClose={()=>setEditor(undefined)} onChanged={reload} onSaved={text=>{setEditor(undefined);setNotice(text);reload();}}/>}
  </div>;
}
