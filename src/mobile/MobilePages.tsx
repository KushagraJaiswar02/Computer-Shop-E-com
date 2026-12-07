import { BrandPage } from '../pages/BrandPage';
import { BrandsPage } from '../pages/BrandsPage';
import { CartStatus } from '../features/cart/CartStatus';
import { CatalogStatus, useProduct, useProductPage, PageLinks, useProductSuggestions } from '../features/catalog/useCatalog';
import React, { useMemo, useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronRight, Search, Heart, ShoppingCart, SlidersHorizontal, ArrowDownUp, Star, X, Cpu, MemoryStick, HardDrive, Monitor, Package, Truck, CreditCard, Check, GitCompareArrows, UserRound, MapPin, ReceiptText, LogOut, Plus, Minus, Trash2, ZoomIn, Menu, ShieldCheck, MessageCircle, ChevronDown } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { CategorySection } from '../components/home/CategorySection';
import { useCategoryDirectory } from '../features/catalog/useCategoryDirectory';
import { manufacturerStyle, useBrandDirectory } from '../features/brands/useBrandDirectory';

import { extractSpecChips } from '../features/catalog/specUtils';
import { formatPrice } from '../lib/utils';
import { useAuth } from '../features/account/useAuth';
import { AccountError, AccountSkeleton } from '../features/account/AccountUi';
import { safeReturnTo, errorMessage, validateRegistration, validateLogin } from '../services/account/validation';
import { cartPreviewConfig } from '../features/cart/cartUiConfig';
import { AccountOrders, AccountOrderDetail } from '../features/checkout/Orders';
import { AccountDetails } from '../features/account/AccountDetails';
import { AccountAddresses } from '../features/account/AccountAddresses';
import { AccountRequests } from '../features/account/AccountRequests';
import type { Product } from '../types';
import './mobile-pages.css';

function MobileProductImage({src,alt,...props}:{src?:string|null;alt:string}&Omit<React.ImgHTMLAttributes<HTMLImageElement>,'src'|'alt'|'onError'>) {
  const fallback=useMemo(()=>{const safe=alt.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').slice(0,34);const styles=getComputedStyle(document.documentElement);const color=(name:string)=>`rgb(${styles.getPropertyValue(name).trim().replace(/\s+/g, ',')})`;const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" x2="1"><stop stop-color="${color('--color-inverse')}"/><stop offset="1" stop-color="${color('--color-text-muted')}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="650" cy="120" r="180" fill="${color('--color-inverse-text')}" opacity=".08"/><text x="48" y="290" fill="${color('--color-inverse-text')}" font-family="Arial,sans-serif" font-size="34" font-weight="700">${safe}</text></svg>`;return `data:image/svg+xml,${encodeURIComponent(svg)}`},[alt]);
  const resolved=src||'';const [image,setImage]=useState(()=>!resolved?fallback:resolved);useEffect(()=>setImage(!resolved?fallback:resolved),[resolved,fallback]);return <img src={image} alt={alt} {...props} onError={()=>setImage(fallback)}/>;
}

function ProductTile({product, compact=false}: {product:Product; compact?:boolean}) {
  const {loading,addToCart,wishlist,toggleWishlist,toggleCompare,compareList}=useStore();
  const [added,setAdded]=useState(false); const saved=wishlist.includes(product.id);const [secondsRemaining,setSecondsRemaining]=useState(()=>product.dealEndsAt?Math.max(0,Math.floor((new Date(product.dealEndsAt).getTime()-Date.now())/1000)):0);
  useEffect(()=>{if(!product.dealEndsAt)return;const timer=window.setInterval(()=>setSecondsRemaining(Math.max(0,Math.floor((new Date(product.dealEndsAt as string).getTime()-Date.now())/1000))),1000);return()=>window.clearInterval(timer)},[product.dealEndsAt]);
  const chips=extractSpecChips(product).slice(0,2);
  return <article className="m-card">
    <div className="m-card-media"><Link to={`/product/${product.slug}`} aria-label={product.name}><MobileProductImage src={product.images[0]} alt={product.name} loading="lazy"/></Link>
      <button className="m-icon-button" aria-label={saved?'Remove from wishlist':'Add to wishlist'} aria-pressed={saved} onClick={()=>toggleWishlist(product.id)}><Heart size={19} fill={saved?'currentColor':'none'}/></button>
    </div>
    <div className="m-card-content"><span style={{fontSize:12,color:'rgb(var(--color-text-muted))'}}>{product.brandName}</span>
      <Link to={`/product/${product.slug}`} className="m-card-name">{product.name}</Link>
      {chips.length>0&&<div className="m-specs">{chips.map(c=><span className="m-spec" key={c}>{c}</span>)}</div>}
      <small>{product.categoryName} · {product.stockStatus==='backorder' ? 'Backorder' : product.stock>0 ? 'In stock' : 'Out of stock'}</small><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:6,marginTop:8}}><div className="m-price">{formatPrice(product.price)}</div><button className="m-add" aria-label="Add to cart" disabled={loading || product.stock <= 0} onClick={async ()=>{if(!await addToCart(product))return;setAdded(true);window.setTimeout(()=>setAdded(false),900)}}>{added?<Check size={20}/>:<ShoppingCart size={19}/>}</button></div>{product.dealEndsAt&&secondsRemaining>0&&<small className="m-deal-countdown">Ends in {Math.floor(secondsRemaining/3600)}h {Math.floor(secondsRemaining%3600/60)}m</small>}
      <button aria-label={`${compareList.includes(product.id)?'Remove from':'Add to'} compare`} onClick={()=>toggleCompare(product.id)} style={{marginTop:7,border:0,background:'transparent',color:'rgb(var(--color-text-muted))',fontSize:12,display:'flex',alignItems:'center',gap:5,padding:'4px 0'}}><GitCompareArrows size={14}/>{compareList.includes(product.id)?'Compared':'Compare'}</button>
    </div>
  </article>;
}

function Section({title,href='/shop',children}: React.PropsWithChildren<{title:string;href?:string}>) { return <section className="m-section"><div className="m-section-head"><h2>{title}</h2><Link to={href}>View all</Link></div>{children}</section>; }

function Home() {
  const featured=useProductPage(new URLSearchParams({sort:'featured',limit:'8'}));
  const newest=useProductPage(new URLSearchParams({sort:'newest',limit:'8'}));
  const deals=useProductPage(new URLSearchParams({deal:'true',sort:'discount',limit:'8'}));
  const rail=(result:typeof featured)=>result.loading||result.error?<CatalogStatus {...result}/>:result.data?.products.length?<div className="m-rail">{result.data.products.map(p=><ProductTile key={p.id} product={p}/>)}</div>:<p className="m-subtitle">No products available yet.</p>;
  return <div className="m-page"><div className="m-hero" style={{minHeight:190,borderRadius:24,padding:22,background:'rgb(var(--color-inverse))',color:'rgb(var(--color-inverse-text))'}}><h1 className="m-title">Find your next upgrade</h1><p>Explore computer hardware and components.</p><Link className="m-button" style={{display:'inline-flex',marginTop:14}} to="/shop">Browse the catalogue <ArrowRight size={16}/></Link></div><CategorySection allCategoriesHref="/categories"/><Section title="Discover hardware">{rail(featured)}</Section><Section title="New arrivals" href="/shop?sort=newest">{rail(newest)}</Section><Section title="Deals" href="/shop?deal=true">{rail(deals)}</Section></div>;
}

function Categories({index=false}:{index?:boolean}) {
  const cats=useCategoryDirectory(); const {categoryId,subcategoryId}=useParams();
  const selected=cats.find(c=>c.id===categoryId);
  const items = selected ? selected.subcategories.map(sub => ({ ...sub, icon: Package })) : cats;
  const back=()=>window.history.back();
  return <div className="m-page"><div style={{display:'flex',alignItems:'center',gap:10,marginBottom:20}}>{!index&&<button aria-label="Back" onClick={back} style={{border:0,background:'transparent',padding:8}}><ArrowLeft/></button>}<div><h1 className="m-title">{selected?selected.name:'Categories'}</h1><div className="m-subtitle">{selected?'Choose a collection':'Find the right parts for your setup'}</div></div></div>
    <div className="m-list">{items.map(item=>{const {icon: Icon} = item;return <Link className="m-row" key={item.id} to={selected?`/category/${selected.id}/${item.id}`:`/category/${item.id}`}><span className="m-row-icon"><Icon size={23}/></span><span className="m-row-copy"><strong>{item.name}</strong></span><ChevronRight/></Link>})}</div>
    {selected&&<Link className="m-button" style={{marginTop:16}} to={`/shop?category=${selected.id}`}>Shop all {selected.name}</Link>}
  </div>;
}

function SearchPage() {
  const navigate=useNavigate(); const [params]=useSearchParams(); const [q,setQ]=useState(params.get('q')||''); const [history,setHistory]=useState<string[]>(()=>JSON.parse(localStorage.getItem('mobile_search_history')||'[]'));
  const matches = useProductSuggestions(q);
  const results = matches.data ?? [];
  const submit=(query=q)=>{if(!query.trim())return;const next=[query,...history.filter(h=>h!==query)].slice(0,5);setHistory(next);localStorage.setItem('mobile_search_history',JSON.stringify(next));navigate(`/shop?q=${encodeURIComponent(query)}`)};
  return <div className="m-page"><div style={{display:'flex',gap:8,alignItems:'center'}}><button aria-label="Back" onClick={()=>navigate(-1)} style={{border:0,background:'transparent',padding:8}}><ArrowLeft/></button><input className="m-input" autoFocus value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&submit()} placeholder="Search laptops, GPUs..."/><button className="m-add" onClick={()=>submit()}><Search/></button></div>
    {!q&&<><Section title="Recent searches">{history.length?<div className="m-list">{history.map(h=><button className="m-row" key={h} onClick={()=>submit(h)}><Search size={18}/><span className="m-row-copy">{h}</span><ArrowRight size={17}/></button>)}</div>:<p className="m-subtitle">Your recent searches will appear here.</p>}</Section><Section title="Suggested searches"><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{['Gaming laptops','RTX graphics cards','DDR5 RAM','NVMe SSD'].map(x=><button className="m-spec" style={{fontSize:14,padding:'10px 12px'}} key={x} onClick={()=>{setQ(x);submit(x)}}>{x}</button>)}</div></Section></>}
    {q&&<div className="m-list" style={{marginTop:18}}>{results.map(p=><Link key={p.id} to={`/product/${p.slug}`} className="m-row"><MobileProductImage src={p.images[0]} alt="" style={{width:58,height:54,objectFit:'contain'}}/><span className="m-row-copy"><strong>{p.name}</strong><small>{formatPrice(p.price)}</small></span><ChevronRight/></Link>)}{(matches.loading || matches.error) && <CatalogStatus {...matches} />}{!matches.loading && !matches.error && !results.length&&<p className="m-subtitle">No matches yet. Try another search.</p>}<button className="m-button" onClick={()=>submit()}>See all results</button></div>}
  </div>;
}

function useSheetHistory(open:boolean,onClose:()=>void){
  const closeRef=React.useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{if(!open)return;const key=`sheet-${Date.now()}`;history.pushState({mobileSheet:key},'','#sheet');const pop=()=>closeRef.current();window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)},[open]);
}
function Sheet({title,onClose,children,footer}:{title:string;onClose:()=>void;children:React.ReactNode;footer?:React.ReactNode}){const dismiss=()=>{if(history.state?.mobileSheet)history.back();else onClose()};return <div className="m-bottom-sheet" onMouseDown={e=>e.target===e.currentTarget&&dismiss()}><section className="m-sheet-panel" role="dialog" aria-modal="true" aria-label={title}><div className="m-sheet-handle"/><div className="m-section-head"><h2>{title}</h2><button className="m-icon-button" style={{position:'static'}} onClick={dismiss} aria-label="Close"><X/></button></div>{children}{footer&&<div className="m-sheet-footer">{footer}</div>}</section></div>}

function Listing({pathCategory='',pathSubcategory=''}:{pathCategory?:string;pathSubcategory?:string}) {
  const {brands}=useStore(); const cats=useCategoryDirectory(); const [params,setParams]=useSearchParams(); const [sheet,setSheet]=useState<'filters'|'sort'|'search'|null>(null);
  const category=params.get('category')||pathCategory; const sub=params.get('subcategory')||pathSubcategory; const query=params.get('q')||''; const sort=params.get('sort')||'featured'; const brand=(params.get('brand')||'').split(',').filter(Boolean); const [draftBrand,setDraftBrand]=useState(brand); const [draftStock,setDraftStock]=useState(params.get('inStock')==='true'); const [draftDeal,setDraftDeal]=useState(params.get('deal')==='true');
  const priceBounds:[number,number]=[0,100_000_000];const [draftMin,setDraftMin]=useState(Number(params.get('minPrice')||priceBounds[0]));const [draftMax,setDraftMax]=useState(Number(params.get('maxPrice')||priceBounds[1]));
  const update=(key:string,value:string|null)=>{const p=new URLSearchParams(params);p.delete('page');value?p.set(key,value):p.delete(key);setParams(p,{replace:key==='sort'})};
  const navigate = useNavigate();
  const queryParams = new URLSearchParams(params);
  if (category) queryParams.set('category', category);
  if (sub) queryParams.set('subcategory', sub);
  const result = useProductPage(queryParams);
  const filtered = result.data?.products ?? [];
  const close=()=>setSheet(null); useSheetHistory(!!sheet,close);
  const title=sub?cats.find(c=>c.id===category)?.subcategories.find(x=>x.id===sub)?.name||'Products':category?cats.find(c=>c.id===category)?.name||'Products':'Shop hardware';
  const openFilters=()=>{setDraftBrand(brand);setDraftStock(params.get('inStock')==='true');setDraftDeal(params.get('deal')==='true');setDraftMin(Number(params.get('minPrice')||priceBounds[0]));setDraftMax(Number(params.get('maxPrice')||priceBounds[1]));setSheet('filters')};
  const applyFilters=()=>{const p=new URLSearchParams(params);p.delete('page');draftBrand.length?p.set('brand',draftBrand.join(',')):p.delete('brand');draftStock?p.set('inStock','true'):p.delete('inStock');draftDeal?p.set('deal','true'):p.delete('deal');draftMin>priceBounds[0]?p.set('minPrice',String(draftMin)):p.delete('minPrice');draftMax<priceBounds[1]?p.set('maxPrice',String(draftMax)):p.delete('maxPrice');setParams(p,{replace:true});close()};
  const activeCount=brand.length+Number(params.has('deal'))+Number(params.has('inStock'))+Number(params.has('minPrice')||params.has('maxPrice'));
  return <div className="m-page"><div className="m-sticky-listing"><h1 className="m-title" style={{fontSize:24}}>{title}</h1><div className="m-list-tools"><button className="m-tool" onClick={()=>setSheet('search')}><Search size={18}/><span>{query||'Search products'}</span></button><button className="m-tool" onClick={openFilters}><SlidersHorizontal size={18}/>Filters{activeCount>0&&<b className="m-filter-count">{activeCount}</b>}</button><button className="m-tool" onClick={()=>setSheet('sort')}><ArrowDownUp size={18}/>Sort</button></div></div>
    <div style={{display:'flex',gap:7,overflowX:'auto',padding:'12px 0'}}>{['All',...cats.map(c=>c.name)].map((name,i)=>{const cat=cats[i-1];const active=i===0?!category:category===cat?.id;return <button key={name} className={`m-chip ${active?'active':''}`} onClick={()=>{const p=new URLSearchParams(params);p.delete('page');if(!cat){p.delete('category');p.delete('subcategory')}else{p.set('category',cat.id);p.delete('subcategory')}if(pathCategory)navigate('/shop?'+p);else setParams(p)}}>{name}</button>})}</div>
    {(query||brand.length>0||params.has('deal')||params.has('inStock')||params.has('minPrice')||params.has('maxPrice'))&&<div style={{display:'flex',gap:7,overflowX:'auto',marginBottom:10}}>{query&&<button className="m-chip" onClick={()=>update('q',null)}>{query} ×</button>}{brand.map(b=><button className="m-chip" key={b} onClick={()=>update('brand',brand.filter(x=>x!==b).join(',')||null)}>{brands.find(x=>x.id===b)?.name||b} ×</button>)}{params.has('deal')&&<button className="m-chip" onClick={()=>update('deal',null)}>Deals ×</button>}{params.has('inStock')&&<button className="m-chip" onClick={()=>update('inStock',null)}>In stock ×</button>}{(params.has('minPrice')||params.has('maxPrice'))&&<button className="m-chip" onClick={()=>{const p=new URLSearchParams(params);p.delete('page');p.delete('minPrice');p.delete('maxPrice');setParams(p)}}>Price range ×</button>}</div>}
    <p className="m-subtitle" style={{fontSize:14}}>{result.data?.total ?? 0} products</p>{result.error || result.loading ? <CatalogStatus {...result} /> : filtered.length?<div className="m-grid">{filtered.map(p=><ProductTile key={p.id} product={p}/>)}</div>:<div className="m-card" style={{padding:22,textAlign:'center'}}>No products found. Adjust your filters.</div>}
    {result.data && <PageLinks {...result.data} />}
    {sheet==='search'&&<Sheet title="Search products" onClose={close}><MobileSearchInline initial={query} onSearch={q=>{update('q',q||null);close()}}/></Sheet>}
    {sheet==='filters'&&<Sheet title="Filters" onClose={close} footer={<button className="m-button" style={{width:'100%'}} onClick={applyFilters}>Show results</button>}><div className="m-filter-group"><h3>Brands in featured-sorted selection</h3>{brands.map(b=><label className="m-check-row" key={b.id}><span>{b.name}</span><input type="checkbox" checked={draftBrand.includes(b.id)} onChange={()=>setDraftBrand(old=>old.includes(b.id)?old.filter(x=>x!==b.id):[...old,b.id])}/></label>)}<h3>Price range</h3><div className="m-two-inputs"><label>Minimum<input className="m-input" type="number" value={draftMin} onChange={e=>setDraftMin(Math.max(priceBounds[0],Number(e.target.value)))}/></label><label>Maximum<input className="m-input" type="number" value={draftMax} onChange={e=>setDraftMax(Math.min(priceBounds[1],Number(e.target.value)))}/></label></div><label className="m-check-row"><span>In stock</span><input type="checkbox" checked={draftStock} onChange={e=>setDraftStock(e.target.checked)}/></label><label className="m-check-row"><span>Deals only</span><input type="checkbox" checked={draftDeal} onChange={e=>setDraftDeal(e.target.checked)}/></label></div></Sheet>}
    {sheet==='sort'&&<Sheet title="Sort by" onClose={close}>{[['featured','Recommended'],['price-low','Price: low to high'],['price-high','Price: high to low'],['discount','Biggest discount'],['newest','Newest']].map(([v,l])=><button key={v} className="m-row" onClick={()=>{update('sort',v==='featured'?null:v);close()}}>{l}<span style={{marginLeft:'auto'}}>{sort===v?'✓':''}</span></button>)}</Sheet>}
  </div>;
}
function MobileSearchInline({initial,onSearch}:{initial:string;onSearch:(q:string)=>void}){const [q,setQ]=useState(initial);return <form onSubmit={e=>{e.preventDefault();onSearch(q)}}><input className="m-input" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search the catalog"/><button className="m-button" style={{width:'100%',marginTop:14}}>Search</button></form>}

function ProductPage(){
  const {slug}=useParams();const {products,loading,addToCart,wishlist,toggleWishlist,compareList,toggleCompare}=useStore();const result=useProduct(slug);const product=result.data;const [image,setImage]=useState(0);const [section,setSection]=useState<string|null>(null);const [expanded,setExpanded]=useState<string|null>(null);const [zoom,setZoom]=useState(false);const close=()=>{setSection(null);setZoom(false)};useSheetHistory(!!section||zoom,close);
  if(result.loading || result.error)return <CatalogStatus {...result} />;
  if(!product)return <div className="m-page"><h1 className="m-title">Product unavailable</h1><Link to="/shop">Browse products</Link></div>;
  const images=product.images.length?product.images:[product.images[0]];const specs=extractSpecChips(product,'highlights');
  const attrs=product.attributes||[];
  return <><div className="m-product-page"><div className="m-gallery" onTouchStart={e=>{(e.currentTarget as HTMLDivElement).dataset.x=String(e.touches[0].clientX)}} onTouchEnd={e=>{const start=Number((e.currentTarget as HTMLDivElement).dataset.x||0),dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>40)setImage((image+(dx<0?1:images.length-1))%images.length)}}><MobileProductImage onClick={()=>setZoom(true)} src={images[image]} alt={product.name}/><button className="m-icon-button" onClick={()=>setZoom(true)} aria-label="Zoom image"><ZoomIn/></button><div className="m-pager">{image+1} / {images.length}</div></div>
    <div className="m-product-info"><p className="m-subtitle">{product.brandName} · {product.categoryName}</p><h1 className="m-title" style={{fontSize:25,marginTop:4}}>{product.name}</h1><p className="m-subtitle">{product.stockStatus==='backorder' ? 'Backorder · currently unavailable to add' : product.stock>0 ? `${product.stock} available` : 'Out of stock'} · SKU: {product.sku}{product.subcategoryName ? ` · ${product.subcategoryName}` : ''}</p><div className="m-price" style={{fontSize:24}}>{formatPrice(product.price)}</div><p className="m-subtitle">{product.shortDescription}</p>
    <div className="m-spec-tiles">{(specs.length?specs:attrs.slice(0,4).map(a=>`${a.name}: ${a.value}`)).slice(0,4).map((s,i)=><div key={s} className="m-spec-tile"><span>{[<Cpu/>,<MemoryStick/>,<HardDrive/>,<Monitor/>][i]}</span><strong>{s}</strong></div>)}</div>
    {['Overview','Full specifications'].map(label=><section className="m-accordion-section" key={label}><button className="m-accordion" aria-expanded={expanded===label} onClick={()=>setExpanded(expanded===label?null:label)}>{label}<ChevronDown style={{transform:expanded===label?'rotate(180deg)':''}}/></button>{expanded===label&&<div className="m-accordion-body">{label==='Overview'?<p>{product.description||'No description available.'}</p>:attrs.length?attrs.map(a=><div className="m-check-row" key={a.name}><strong>{a.name}</strong><span>{a.value}</span></div>):<p>No specifications available.</p>}</div>}</section>)}
    <div className="m-secondary-actions"><button className="m-secondary" onClick={()=>toggleCompare(product.id)}><GitCompareArrows size={18}/>{compareList.includes(product.id)?'Remove from compare':'Compare products'}</button><Link className="m-secondary" to="/enquiry?request=product"><MessageCircle size={18}/>Ask Tech</Link></div>
    <div className="m-section"><div className="m-section-head"><h2>Related products</h2><Link to="/shop">View all</Link></div><div className="m-rail">{products.filter(p=>p.id!==product.id&&p.categoryId===product.categoryId).slice(0,6).map(p=><ProductTile key={p.id} product={p}/>)}</div></div>
  </div></div><div className="m-sticky-action"><div><span style={{display:'block',fontSize:12,color:'rgb(var(--color-text-muted))'}}>Price</span><strong>{formatPrice(product.price)}</strong></div><button className="m-icon-button" style={{position:'static',border:'1px solid rgb(var(--color-border))'}} onClick={()=>toggleWishlist(product.id)} aria-label="Toggle wishlist"><Heart fill={wishlist.includes(product.id)?'currentColor':'none'}/></button><button className="m-button" disabled={loading || product.stock <= 0} onClick={()=>addToCart(product)}><ShoppingCart size={18}/>Add to cart</button></div>
  {zoom&&<Sheet title="Product image" onClose={close}><MobileProductImage style={{width:'100%',height:'65dvh',objectFit:'contain'}} src={images[image]} alt={product.name}/></Sheet>}
  </>;
}

function Cart() {
  const {cart,cartCount,cartSubtotal,loading,error,signedIn,missing,clearCart,updateCartQuantity,removeFromCart}=useStore();
  return <><div className="m-page"><h1 className="m-title">Your cart ({cartCount})</h1>
    <CartStatus />
    {(cart.length > 0 || missing.length > 0) && <button className="m-tool" disabled={loading || !!error} onClick={clearCart}>Clear Cart</button>}
    {!cart.length?(!loading && !error && signedIn && !missing.length && <div className="m-empty"><span className="m-row-icon"><ShoppingCart/></span><h2>Your cart is empty</h2><p className="m-subtitle">Find the gear for your next upgrade.</p><Link className="m-button" to="/shop">Explore products</Link></div>):<div className="m-list">{cart.map(item=><CartSwipeItem busy={loading || !!error} item={item} onQuantity={updateCartQuantity} onRemove={removeFromCart} key={item.product.id}/>)}</div>}
    {cart.length>0 && <section className="space-y-3 py-4">
      <p>Total <strong>{formatPrice(cartSubtotal)}</strong></p>
      <Link to="/checkout" className="m-button">Review checkout</Link>
    </section>}
    <div style={{height:20}}/></div></>}

function CartSwipeItem({item,onQuantity,onRemove,busy}:{busy:boolean;item:{product:Product;quantity:number;unitPrice:number};onQuantity:(id:string,q:number)=>void;onRemove:(id:string)=>void}){const start=React.useRef(0);return <article className="m-cart-item" onTouchStart={e=>{start.current=e.touches[0].clientX}} onTouchEnd={e=>{if(!busy&&start.current-e.changedTouches[0].clientX>72)onRemove(item.product.id)}}><MobileProductImage src={item.product.images[0]} alt=""/><div style={{flex:1,minWidth:0}}><Link to={`/product/${item.product.slug}`} className="m-cart-name">{item.product.name}</Link><strong>{formatPrice(item.unitPrice)}</strong><div className="m-qty"><button disabled={busy} aria-label="Decrease quantity" onClick={()=>onQuantity(item.product.id,item.quantity-1)}><Minus size={18}/></button><span>{item.quantity}</span><button aria-label="Increase quantity" disabled={busy || item.quantity >= Math.min(99,item.product.stock)} onClick={()=>onQuantity(item.product.id,item.quantity+1)}><Plus size={18}/></button></div></div><button disabled={busy} className="m-remove" aria-label="Remove item" onClick={()=>onRemove(item.product.id)}><Trash2 size={19}/></button></article>}


function MobileWishlistPage(){const {products,wishlist,toggleWishlist,addToCart}=useStore();const saved=products.filter(p=>wishlist.includes(p.id));return <div className="m-page"><h1 className="m-title">Wishlist</h1><p className="m-subtitle">{saved.length} saved products · Saved only in this browser.</p>{saved.length?<div className="m-grid">{saved.map(p=><ProductTile key={p.id} product={p}/>)}</div>:<div className="m-empty"><Heart size={36}/><h2>No saved products yet</h2><p className="m-subtitle">Tap the heart on any product to save it here.</p><Link to="/shop" className="m-button">Browse products</Link></div>}</div>}

function MobileComparePage(){const {products,compareList,toggleCompare,clearCompare}=useStore();const compared=compareList.map(id=>products.find(p=>p.id===id)).filter(Boolean) as Product[];return <div className="m-page"><div className="m-section-head"><h1 className="m-title">Compare</h1><button className="m-text-button" onClick={clearCompare}>Clear all</button></div>{!compared.length?<div className="m-empty"><GitCompareArrows size={34}/><h2>Nothing to compare yet</h2><Link className="m-button" to="/shop">Find products</Link></div>:<div className="m-compare-scroll"><div className="m-compare-row"><strong className="m-compare-label">Product</strong>{compared.map(p=><div className="m-compare-product" key={p.id}><button onClick={()=>toggleCompare(p.id)} aria-label="Remove"><X size={18}/></button><MobileProductImage src={p.images[0]} alt=""/><Link to={`/product/${p.slug}`}>{p.name}</Link></div>)}</div>{['Price','Brand','Category',...new Set(compared.flatMap(p=>p.attributes.map(a=>a.name)))].map(field=><div className="m-compare-row" key={field}><strong className="m-compare-label">{field}</strong>{compared.map(p=><span className="m-compare-value" key={p.id}>{field==='Price'?formatPrice(p.price):field==='Brand'?p.brandName:field==='Category'?p.categoryName:p.attributes.find(a=>a.name===field)?.value||'—'}</span>)}</div>)}</div>}</div>}

function MobileBrandsPage(){return <BrandsPage/>}

function MobileBrandPage(){return <BrandPage/>}

function Account(){const auth=useAuth();const [error,setError]=useState('');const navigate=useNavigate();const {theme,toggleTheme}=useStore();return <div className="m-page"><h1 className="m-title">Account</h1>{auth.user?<div className="m-user"><span>{auth.user.name.charAt(0).toUpperCase()}</span><div><strong>{auth.user.name}</strong><small>{auth.user.email}</small></div></div>:<div className="m-account-cta"><p>Sign in to see your orders and account details.</p><Link className="m-button" to="/login">Sign in</Link><Link className="m-outline-button" to="/register">Create account</Link></div>}<div className="m-list">{[{label:'Orders',to:'/account/orders',Icon:ReceiptText},{label:'Addresses (this browser)',to:'/account/addresses',Icon:MapPin},{label:'Wishlist',to:'/wishlist',Icon:Heart},{label:'Account details',to:'/account/details',Icon:UserRound},{label:'Demo product requests',to:'/account/requests',Icon:ReceiptText}].map(({label,to,Icon})=><Link className="m-row" to={to} key={to}><Icon size={21}/><span className="m-row-copy"><strong>{label}</strong></span><ChevronRight/></Link>)}<button className="m-row" onClick={toggleTheme}><span className="m-row-icon" style={{width:40,height:40}}>{theme==='dark'?'☀':'☾'}</span><span className="m-row-copy"><strong>Appearance</strong><small>{theme==='dark'?'Dark mode':'Light mode'}</small></span><ChevronRight/></button>{auth.user&&<button className="m-row" onClick={async()=>{try { await auth.logout(); navigate('/login'); } catch (failure) { setError(errorMessage(failure)); }}}><LogOut size={21}/><span className="m-row-copy"><strong>Logout</strong></span><ChevronRight/></button>}{error&&<p role="alert">{error}</p>}</div></div>}

function Auth({register=false}:{register?:boolean}) {
  const auth = useAuth(), navigate = useNavigate(), location = useLocation();
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const [email,setEmail] = useState(''), [password,setPassword] = useState(''), [name,setName] = useState(''), [error,setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const values = { name, email, password };
    const invalid = Object.values(register ? validateRegistration(values) : validateLogin(values))[0];
    setError(invalid || '');
    if (invalid) return;
    try {
      if (register) {
        await auth.register(values);
        setPassword('');
        navigate('/login?returnTo=' + encodeURIComponent(returnTo), { replace: true, state: { registered: true } });
      } else await auth.login(values);
    } catch (failure) { setError(errorMessage(failure)); }
  }
  if (auth.initializing) return <AccountSkeleton />;
  if (auth.error) return <AccountError message={auth.error} retry={auth.refresh} />;
  if (auth.user && !auth.busy) return <Navigate to={returnTo} replace />;
  return <div className="m-page m-auth"><Link className="m-back" to="/"><ArrowLeft/> Back to shop</Link><div className="m-auth-card"><span className="m-row-icon"><UserRound/></span><h1 className="m-title">{register?'Create your account':'Welcome back'}</h1><p className="m-subtitle">{register?'Save your favourites and track your orders.':'Sign in to manage your account.'}</p>{auth.notice && <p role="alert" className="m-error">{auth.notice}</p>}{!register && location.state?.registered && <p role="status">Account created. Sign in to continue.</p>}{!register && location.state?.passwordChanged && <p role="status">Password changed. Sign in again.</p>}<form onSubmit={submit}>{register&&<><input className="m-input" required placeholder="Full name" value={name} onChange={e=>setName(e.target.value)}/></>}<input className="m-input" type="email" required placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)}/><input className="m-input" type="password" required minLength={register ? 15 : 1} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)}/>{error&&<p role="alert" className="m-error">{error}</p>}<button className="m-button" disabled={auth.busy}>{auth.busy?'Please wait…':register?'Create account':'Sign in'}</button></form><p className="m-auth-switch">{register?'Already have an account?':'New to CompShop?'} <Link to={(register?'/login':'/register')+'?returnTo='+encodeURIComponent(returnTo)}>{register?'Sign in':'Create account'}</Link></p></div></div>}

function AdminMessage(){return <div className="m-page m-empty"><Monitor size={40}/><h1 className="m-title">Best viewed on desktop</h1><p className="m-subtitle">The store administration workspace is designed for a larger screen.</p></div>}
function GenericAccount(){const {pathname}=useLocation();return <div className="m-page m-account-subpage"><Link className="m-back" to="/account"><ArrowLeft/> Account</Link><div className="account-ui">{pathname.includes('/orders/')?<AccountOrderDetail/>:pathname.endsWith('/orders')?<AccountOrders/>:pathname.endsWith('/addresses')?<AccountAddresses/>:pathname.endsWith('/details')?<AccountDetails/>:pathname.endsWith('/requests')?<AccountRequests/>:<AccountOrders/>}</div></div>}

export default function MobilePages({screen}:{screen:string}) {
  const {pathname}=useLocation(); const parts=pathname.split('/').filter(Boolean);
  switch(screen){case 'home':return <Home/>;case 'categories':return <Categories index/>;case 'category':return parts.length>2?<Listing pathCategory={parts[1]} pathSubcategory={parts[2]}/>:<Categories/>;case 'shop':return <Listing/>;case 'product':return <ProductPage/>;case 'cart':return <Cart/>;case 'wishlist':return <MobileWishlistPage/>;case 'compare':return <MobileComparePage/>;case 'brands':return <MobileBrandsPage/>;case 'brand':return <MobileBrandPage/>;case 'account':return pathname==='/account'?<Account/>:<GenericAccount/>;case 'login':return <Auth/>;case 'register':return <Auth register/>;case 'search':return <SearchPage/>;case 'admin':return <AdminMessage/>;default:return <Listing/>;}
}

