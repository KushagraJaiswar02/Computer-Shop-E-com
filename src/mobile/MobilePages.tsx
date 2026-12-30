import { DEFAULT_HOMEPAGE_CONFIG } from '../data/mockData';
import { ShopPage } from '../pages/ShopPage';
import { BrandPage } from '../pages/BrandPage';
import { BrandsPage } from '../pages/BrandsPage';
import { CartStatus } from '../features/cart/CartStatus';
import { CatalogStatus, useProduct, useProductPage, PageLinks, useProductSuggestions } from '../features/catalog/useCatalog';
import { selectedFirst, useSelectedProducts } from '../features/catalog/useSelectedProducts';
import type { HomepageSectionType } from '../types';
import React, { useMemo, useState, useEffect } from 'react';
import { Link, Outlet, useLocation, useMatch, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronRight, Search, Heart, ShoppingCart, SlidersHorizontal, ArrowDownUp, Star, X, Cpu, MemoryStick, HardDrive, Monitor, Package, Truck, CreditCard, Check, GitCompareArrows, UserRound, MapPin, ReceiptText, LogOut, Plus, Minus, Trash2, ZoomIn, Menu, ShieldCheck, Shield, MessageCircle, ChevronDown, Moon, Sun } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { CategorySection } from '../components/home/CategorySection';
import { useCategoryDirectory } from '../features/catalog/useCategoryDirectory';
import { manufacturerStyle, useBrandDirectory } from '../features/brands/useBrandDirectory';

import { extractSpecChips } from '../features/catalog/specUtils';
import { formatPrice } from '../lib/utils';
import { useAuth } from '../features/account/useAuth';
import { ProductEnquiryModal } from '../features/product/ProductEnquiryModal';
import { AuthScreen } from '../features/account/AuthScreen';
import { useModalFocus } from '../hooks/useModalFocus';
import { accountConfig } from '../config/account';
import { errorMessage } from '../services/account/validation';
import { cartPreviewConfig } from '../features/cart/cartUiConfig';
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
      <button data-card-action="wish" className="m-icon-button" aria-label={saved?'Remove from wishlist':'Add to wishlist'} aria-pressed={saved} onClick={()=>toggleWishlist(product.id)}><Heart size={19} fill={saved?'currentColor':'none'}/></button>
    </div>
    <div className="m-card-content"><span style={{fontSize:12,color:'rgb(var(--color-text-muted))'}}>{product.brandName}</span>
      <Link to={`/product/${product.slug}`} className="m-card-name">{product.name}</Link>
      {chips.length>0&&<div className="m-specs">{chips.map(c=><span className="m-spec" key={c}>{c}</span>)}</div>}
      <small>{product.categoryName} · {product.stock>0 ? 'In stock' : 'Out of stock'}</small><div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:6,marginTop:8}}><div className="m-price">{formatPrice(product.price)}</div><button data-card-action="cart" className="m-add" aria-label="Add to cart" disabled={loading || product.stock <= 0} onClick={async ()=>{if(!await addToCart(product))return;setAdded(true);window.setTimeout(()=>setAdded(false),900)}}>{added?<Check size={20}/>:<ShoppingCart size={19}/>}</button></div>{product.dealEndsAt&&secondsRemaining>0&&<small className="m-deal-countdown">Ends in {Math.floor(secondsRemaining/3600)}h {Math.floor(secondsRemaining%3600/60)}m</small>}
      <button data-card-action="compare" aria-label={`${compareList.includes(product.id)?'Remove from':'Add to'} compare`} onClick={()=>toggleCompare(product.id)} style={{marginTop:7,border:0,background:'transparent',color:'rgb(var(--color-text-muted))',fontSize:12,display:'flex',alignItems:'center',gap:5,padding:'4px 0'}}><GitCompareArrows size={14}/>{compareList.includes(product.id)?'Compared':'Compare'}</button>
    </div>
  </article>;
}

function Section({title,href='/shop',children}: React.PropsWithChildren<{title:string;href?:string}>) { return <section className="m-section"><div className="m-section-head"><h2>{title}</h2><Link to={href}>View all</Link></div>{children}</section>; }

function Home() {
  const {products,homepageConfig}=useStore();
  const brandDirectory=useBrandDirectory();
  const [slide,setSlide]=useState(0);
  const slides=homepageConfig.heroSlides.filter(item=>item.isActive).sort((a,b)=>a.sortOrder-b.sortOrder);
  const featured=useProductPage(new URLSearchParams({sort:'featured',limit:'8'}));
  const deals=useProductPage(new URLSearchParams({deal:'true',sort:'discount',limit:'8'}));
  const activeSlide=slides[slide%Math.max(slides.length,1)];
  const defaultImage=DEFAULT_HOMEPAGE_CONFIG.heroSlides.find(item=>item.heroMode===activeSlide?.heroMode)?.imageUrl;
  const heroImage=activeSlide?.useCustomImage ? activeSlide.mobileImageUrl || activeSlide.imageUrl : defaultImage;
  const rail=(rows:Product[],loading:boolean,error:string|undefined,retry:()=>void)=>loading||error?<CatalogStatus error={error} retry={retry}/>:rows.length?<div className="m-rail">{rows.map(product=><ProductTile key={product.id} product={product}/>)}</div>:<p className="m-subtitle">No products available yet.</p>;
  const pickedFeatured=useSelectedProducts(homepageConfig.featuredProductIds);
  const pickedDeals=useSelectedProducts(homepageConfig.dealProductIds);
  const featuredRows=(featured.data?.products??[]).filter(product=>product.isFeatured);
  const featuredProducts=selectedFirst(pickedFeatured,featuredRows.length?featuredRows:(featured.data?.products??[]),8);
  const dealProducts=selectedFirst(pickedDeals,deals.data?.products??[],8);
  const onTouchStart=(event:React.TouchEvent<HTMLDivElement>)=>{event.currentTarget.dataset.startX=String(event.touches[0].clientX)};
  const onTouchEnd=(event:React.TouchEvent<HTMLDivElement>)=>{const start=Number(event.currentTarget.dataset.startX||0);const delta=event.changedTouches[0].clientX-start;if(Math.abs(delta)>40&&slides.length)setSlide(current=>(current+(delta<0?1:slides.length-1))%slides.length)};
  const blocks:Partial<Record<HomepageSectionType,React.ReactNode>>={
    hero:activeSlide && <div className="m-hero" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} style={{minHeight:210,borderRadius:0,overflow:'hidden',position:'relative',padding:22,backgroundImage:`linear-gradient(to bottom,rgb(var(--color-background)),transparent 9%,transparent 82%,rgb(var(--color-background))),linear-gradient(90deg, rgb(var(--color-inverse) / .94), rgb(var(--color-inverse) / .3)),url(${JSON.stringify(heroImage||'')})`,backgroundSize:'cover',backgroundPosition:activeSlide?.imagePosition||'center'}}>
      <div style={{position:'relative',maxWidth:270,color:'rgb(var(--color-inverse-text))'}}><p style={{fontSize:12,fontWeight:700,color:'rgb(var(--color-primary))',textTransform:'uppercase'}}>{activeSlide?.eyebrow||'Built for your next upgrade'}</p><h1 className="m-title" style={{fontSize:27,lineHeight:1.08,margin:'10px 0'}}>{activeSlide?.title||'Power up your setup'}</h1><p style={{fontSize:14,lineHeight:1.4,marginBottom:14}}>{activeSlide?.description||'Find the hardware that moves you forward.'}</p><Link className="m-button" style={{display:'inline-flex',minHeight:44,padding:'0 14px',fontSize:14}} to={activeSlide?.ctaUrl||'/shop'}>{activeSlide?.ctaLabel||'Shop now'}<ArrowRight size={16}/></Link></div>
      {slides.length>1&&<div style={{position:'absolute',bottom:5,right:6,display:'flex',gap:0}}>{slides.map((item,index)=><button key={item.id} aria-label={`Slide ${index+1}`} aria-pressed={index===slide} onClick={()=>setSlide(index)} style={{width:44,height:44,border:0,borderRadius:8,background:'transparent',position:'relative'}}><span style={{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%,-50%)',width:index===slide?20:7,height:7,borderRadius:8,background:index===slide?'rgb(var(--color-primary))':'white'}}/></button>)}</div>}
    </div>,
    categories:<CategorySection allCategoriesHref="/categories"/>,
    deals:<Section title="Hot deals" href="/shop?deal=true">{rail(dealProducts,deals.loading,deals.error,deals.retry)}</Section>,
    brands:<Section title="Shop by brand" href="/brands"><div className="m-rail">{brandDirectory.map(brand=><Link key={brand.id} to={`/brands/${brand.slug}`} className="manufacturer m-brand-chip" style={manufacturerStyle(brand.slug)}>{brand.logo?<span aria-hidden="true" dangerouslySetInnerHTML={{__html:brand.logo}}/>:null}<strong>{brand.name}</strong></Link>)}</div></Section>,
    bestsellers:<Section title="Trending products">{rail(featured.data?.products??products,featured.loading,featured.error,featured.retry)}</Section>,
    trust_support:<div className="m-promo"><strong>Build your next setup</strong><p>Explore hand-picked components and accessories.</p><Link to="/shop" className="m-button" style={{display:'inline-flex'}}>Explore the shop</Link></div>,
    featured_products:<Section title="Featured hardware" href="/shop?sort=featured">{rail(featuredProducts,featured.loading,featured.error,featured.retry)}</Section>,
  };
  const ordered=[...homepageConfig.sections].filter(section=>section.enabled).sort((a,b)=>a.order-b.order);
  return <div className="m-page">{ordered.map(section=><React.Fragment key={section.id}>{blocks[section.id]}</React.Fragment>)}</div>;
}

function Categories({index=false}:{index?:boolean}) {
  const [expandedSub, setExpandedSub] = useState<string | null>(null);
  const cats=useCategoryDirectory(); const {categoryId,subcategoryId}=useParams();
  const selected=cats.find(c=>c.id===categoryId);
  const items = selected ? selected.subcategories.map(sub => ({ ...sub, icon: Package })) : cats;
  const back=()=>window.history.back();
  return <div className="m-page"><div style={{display:'flex',alignItems:'center',gap:10,marginBottom:20}}>{!index&&<button aria-label="Back" onClick={back} style={{border:0,background:'transparent',padding:8}}><ArrowLeft/></button>}<div><h1 className="m-title">{selected?selected.name:'Categories'}</h1><div className="m-subtitle">{selected?'Choose a collection':'Find the right parts for your setup'}</div></div></div>
    <div className="m-list">{items.map(item=>{const {icon: Icon} = item;const hasDropdown=selected?.id==='storage-ssd'&&(item.id==='hard-disk'||item.id==='ssd');if(hasDropdown){const open=expandedSub===item.id;return <div key={item.id}><button type="button" className="m-row" style={{width:'100%',textAlign:'left',background:'transparent'}} aria-expanded={open} onClick={()=>setExpandedSub(c=>c===item.id?null:item.id)}><span className="m-row-icon"><Icon size={23}/></span><span className="m-row-copy"><strong>{item.name}</strong></span><ChevronRight style={{transform:open?'rotate(90deg)':undefined,transition:'transform 150ms ease'}}/></button>{open&&<div style={{paddingLeft:20,display:'grid',gap:8,margin:'6px 0 10px'}}><Link className="m-row" to={`/shop?category=storage-ssd&subcategory=${item.id}&spec=Internal`}><span className="m-row-copy"><strong>Internal {item.name}</strong></span><ChevronRight/></Link><Link className="m-row" to={`/shop?category=storage-ssd&subcategory=${item.id}&spec=External`}><span className="m-row-copy"><strong>External {item.name}</strong></span><ChevronRight/></Link></div>}</div>;}return <Link className="m-row" key={item.id} to={selected?`/category/${selected.id}/${item.id}`:`/category/${item.id}`}><span className="m-row-icon"><Icon size={23}/></span><span className="m-row-copy"><strong>{item.name}</strong></span><ChevronRight/></Link>})}</div>
    {selected&&<Link className="m-button" style={{marginTop:16}} to={`/shop?category=${selected.id}`}>Shop all {selected.name}</Link>}
  </div>;
}

function SearchPage() {
  const navigate=useNavigate(); const [params]=useSearchParams(); const [q,setQ]=useState(params.get('q')||''); const [history,setHistory]=useState<string[]>(()=>JSON.parse(localStorage.getItem('mobile_search_history')||'[]'));
  const matches = useProductSuggestions(q);
  const results = matches.data ?? [];
  const submit=(query=q)=>{if(!query.trim())return;const next=[query,...history.filter(h=>h!==query)].slice(0,5);setHistory(next);localStorage.setItem('mobile_search_history',JSON.stringify(next));navigate(`/shop?q=${encodeURIComponent(query)}`)};
  return <div className="m-page"><div style={{display:'flex',gap:8,alignItems:'center'}}><button aria-label="Back" onClick={()=>navigate(-1)} style={{border:0,background:'transparent',padding:8}}><ArrowLeft/></button><input className="m-input" type="search" inputMode="search" aria-label="Search products" autoFocus value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>e.key==='Enter'&&submit()} placeholder="Search laptops, GPUs..."/><button className="m-add" aria-label="Submit search" onClick={()=>submit()}><Search/></button></div>
    {!q&&<><Section title="Recent searches">{history.length?<div className="m-list">{history.map(h=><button className="m-row" key={h} onClick={()=>submit(h)}><Search size={18}/><span className="m-row-copy">{h}</span><ArrowRight size={17}/></button>)}</div>:<p className="m-subtitle">Your recent searches will appear here.</p>}</Section><Section title="Suggested searches"><div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{['Gaming laptops','RTX graphics cards','DDR5 RAM','NVMe SSD'].map(x=><button className="m-spec" style={{fontSize:14,padding:'10px 12px'}} key={x} onClick={()=>{setQ(x);submit(x)}}>{x}</button>)}</div></Section></>}
    {q&&<div className="m-list" style={{marginTop:18}}>{results.map(p=><Link key={p.id} to={`/product/${p.slug}`} className="m-row"><MobileProductImage src={p.images[0]} alt="" style={{width:58,height:54,objectFit:'contain'}}/><span className="m-row-copy"><strong>{p.name}</strong><small>{formatPrice(p.price)}</small></span><ChevronRight/></Link>)}{(matches.loading || matches.error) && <CatalogStatus {...matches} />}{!matches.loading && !matches.error && !results.length&&<p className="m-subtitle">No matches yet. Try another search.</p>}<button className="m-button" onClick={()=>submit()}>See all results</button></div>}
  </div>;
}

function Sheet({title,onClose,children,footer}:{title:string;onClose:()=>void;children:React.ReactNode;footer?:React.ReactNode}){
  const panel=React.useRef<HTMLElement>(null);
  const titleId=React.useId();
  useModalFocus(panel,onClose);
  return <div className="m-bottom-sheet" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section ref={panel} className="m-sheet-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <div className="m-sheet-handle"/>
      <div className="m-section-head"><h2 id={titleId}>{title}</h2>
        <button className="m-icon-button" style={{position:'static'}} onClick={onClose} aria-label="Close dialog"><X aria-hidden="true"/></button>
      </div>
      <div className="m-sheet-content">{children}</div>
      {footer&&<div className="m-sheet-footer">{footer}</div>}
    </section>
  </div>;
}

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
  const close=()=>setSheet(null);
  const title=sub?cats.find(c=>c.id===category)?.subcategories.find(x=>x.id===sub)?.name||'Products':category?cats.find(c=>c.id===category)?.name||'Products':'Shop hardware';
  const openFilters=()=>{setDraftBrand(brand);setDraftStock(params.get('inStock')==='true');setDraftDeal(params.get('deal')==='true');setDraftMin(Number(params.get('minPrice')||priceBounds[0]));setDraftMax(Number(params.get('maxPrice')||priceBounds[1]));setSheet('filters')};
  const applyFilters=()=>{const p=new URLSearchParams(params);p.delete('page');draftBrand.length?p.set('brand',draftBrand.join(',')):p.delete('brand');draftStock?p.set('inStock','true'):p.delete('inStock');draftDeal?p.set('deal','true'):p.delete('deal');draftMin>priceBounds[0]?p.set('minPrice',String(draftMin)):p.delete('minPrice');draftMax<priceBounds[1]?p.set('maxPrice',String(draftMax)):p.delete('maxPrice');setParams(p,{replace:true});close()};
  const activeCount=brand.length+Number(params.has('deal'))+Number(params.has('inStock'))+Number(params.has('minPrice')||params.has('maxPrice'));
  return <div className="m-page"><div className="m-sticky-listing"><h1 className="m-title" style={{fontSize:24}}>{title}</h1><div className="m-list-tools"><button className="m-tool" aria-haspopup="dialog" onClick={()=>setSheet('search')}><Search size={18}/><span>{query||'Search products'}</span></button><button className="m-tool" aria-haspopup="dialog" onClick={openFilters}><SlidersHorizontal size={18}/>Filters{activeCount>0&&<b className="m-filter-count" aria-label={activeCount+' active filters'}>{activeCount}</b>}</button><button className="m-tool" aria-haspopup="dialog" onClick={()=>setSheet('sort')}><ArrowDownUp size={18}/>Sort</button></div></div>
    <div style={{display:'flex',gap:7,overflowX:'auto',padding:'12px 0'}}>{['All',...cats.map(c=>c.name)].map((name,i)=>{const cat=cats[i-1];const active=i===0?!category:category===cat?.id;return <button key={name} className={`m-chip ${active?'active':''}`} onClick={()=>{const p=new URLSearchParams(params);p.delete('page');if(!cat){p.delete('category');p.delete('subcategory')}else{p.set('category',cat.id);p.delete('subcategory')}if(pathCategory)navigate('/shop?'+p);else setParams(p)}}>{name}</button>})}</div>
    {(query||brand.length>0||params.has('deal')||params.has('inStock')||params.has('minPrice')||params.has('maxPrice'))&&<div style={{display:'flex',gap:7,overflowX:'auto',marginBottom:10}}>{query&&<button className="m-chip" onClick={()=>update('q',null)}>{query} ×</button>}{brand.map(b=><button className="m-chip" key={b} onClick={()=>update('brand',brand.filter(x=>x!==b).join(',')||null)}>{brands.find(x=>x.id===b)?.name||b} ×</button>)}{params.has('deal')&&<button className="m-chip" onClick={()=>update('deal',null)}>Deals ×</button>}{params.has('inStock')&&<button className="m-chip" onClick={()=>update('inStock',null)}>In stock ×</button>}{(params.has('minPrice')||params.has('maxPrice'))&&<button className="m-chip" onClick={()=>{const p=new URLSearchParams(params);p.delete('page');p.delete('minPrice');p.delete('maxPrice');setParams(p)}}>Price range ×</button>}</div>}
    <p className="m-subtitle" style={{fontSize:14}}>{result.data?.total ?? 0} products</p>{result.error || result.loading ? <CatalogStatus {...result} /> : filtered.length?<div className="m-grid">{filtered.map(p=><ProductTile key={p.id} product={p}/>)}</div>:<div className="m-card" style={{padding:22,textAlign:'center'}}>No products found. Adjust your filters.</div>}
    {result.data && <PageLinks {...result.data} />}
    {sheet==='search'&&<Sheet title="Search products" onClose={close}><MobileSearchInline initial={query} onSearch={q=>{update('q',q||null);close()}}/></Sheet>}
    {sheet==='filters'&&<Sheet title="Filters" onClose={close} footer={<button className="m-button" style={{width:'100%'}} disabled={draftMin>draftMax} onClick={applyFilters}>Show results</button>}><div className="m-filter-group"><h3>Brands in featured-sorted selection</h3>{brands.map(b=><label className="m-check-row" key={b.id}><span>{b.name}</span><input type="checkbox" checked={draftBrand.includes(b.id)} onChange={()=>setDraftBrand(old=>old.includes(b.id)?old.filter(x=>x!==b.id):[...old,b.id])}/></label>)}<h3>Price range</h3>{draftMin>draftMax && <p role="alert" id="mobile-price-error">Minimum price must be at most the maximum.</p>}<div className="m-two-inputs"><label>Minimum<input className="m-input" type="number" inputMode="decimal" aria-invalid={draftMin>draftMax} aria-describedby={draftMin>draftMax ? 'mobile-price-error' : undefined} value={draftMin} onChange={e=>setDraftMin(Math.max(priceBounds[0],Number(e.target.value)))}/></label><label>Maximum<input className="m-input" type="number" inputMode="decimal" aria-invalid={draftMin>draftMax} aria-describedby={draftMin>draftMax ? 'mobile-price-error' : undefined} value={draftMax} onChange={e=>setDraftMax(Math.min(priceBounds[1],Number(e.target.value)))}/></label></div><label className="m-check-row"><span>In stock</span><input type="checkbox" checked={draftStock} onChange={e=>setDraftStock(e.target.checked)}/></label><label className="m-check-row"><span>Deals only</span><input type="checkbox" checked={draftDeal} onChange={e=>setDraftDeal(e.target.checked)}/></label></div></Sheet>}
    {sheet==='sort'&&<Sheet title="Sort by" onClose={close}>{[['featured','Recommended'],['price-low','Price: low to high'],['price-high','Price: high to low'],['discount','Biggest discount'],['newest','Newest']].map(([v,l])=><button key={v} className="m-row" onClick={()=>{update('sort',v==='featured'?null:v);close()}}>{l}<span style={{marginLeft:'auto'}}>{sort===v?'✓':''}</span></button>)}</Sheet>}
  </div>;
}
function MobileSearchInline({initial,onSearch}:{initial:string;onSearch:(q:string)=>void}){const [q,setQ]=useState(initial);return <form onSubmit={e=>{e.preventDefault();onSearch(q)}}><input className="m-input" type="search" inputMode="search" aria-label="Catalogue search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search the catalog"/><button className="m-button" style={{width:'100%',marginTop:14}}>Search</button></form>}

function ProductPage(){
  const {slug}=useParams();const {products,loading,addToCart,wishlist,toggleWishlist,compareList,toggleCompare}=useStore();const result=useProduct(slug);const product=result.data;const [image,setImage]=useState(0);const [expanded,setExpanded]=useState<string|null>(null);const [zoom,setZoom]=useState(false);const [asking,setAsking]=useState(false);const close=()=>setZoom(false);
  if(result.loading || result.error)return <CatalogStatus {...result} />;
  if(!product)return <div className="m-page"><h1 className="m-title">Product unavailable</h1><Link to="/shop">Browse products</Link></div>;
  const images=product.images.length?product.images:[product.images[0]];const specs=extractSpecChips(product,'highlights');
  const attrs=product.attributes||[];
  return <><div className="m-product-page"><div className="m-gallery" onTouchStart={e=>{(e.currentTarget as HTMLDivElement).dataset.x=String(e.touches[0].clientX)}} onTouchEnd={e=>{const start=Number((e.currentTarget as HTMLDivElement).dataset.x||0),dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>40)setImage((image+(dx<0?1:images.length-1))%images.length)}}><MobileProductImage onClick={()=>setZoom(true)} src={images[image]} alt={product.name}/><button className="m-icon-button" onClick={()=>setZoom(true)} aria-label="Zoom image"><ZoomIn/></button><div className="m-pager">{image+1} / {images.length}</div></div>
    <div className="m-product-info"><p className="m-subtitle">{product.brandName} · {product.categoryName}</p><h1 className="m-title" style={{fontSize:25,marginTop:4}}>{product.name}</h1><p className="m-subtitle">{product.stock>0 ? `${product.stock} available` : 'Out of stock'} · SKU: {product.sku}{product.subcategoryName ? ` · ${product.subcategoryName}` : ''}</p><div className="m-price" style={{fontSize:24}}>{formatPrice(product.price)}</div><p className="m-subtitle">{product.shortDescription}</p>
    <div className="m-spec-tiles">{(specs.length?specs:attrs.slice(0,4).map(a=>`${a.name}: ${a.value}`)).slice(0,4).map((s,i)=><div key={s} className="m-spec-tile"><span>{[<Cpu/>,<MemoryStick/>,<HardDrive/>,<Monitor/>][i]}</span><strong>{s}</strong></div>)}</div>
    {['Overview','Full specifications'].map(label=><section className="m-accordion-section" key={label}><button className="m-accordion" aria-expanded={expanded===label} onClick={()=>setExpanded(expanded===label?null:label)}>{label}<ChevronDown style={{transform:expanded===label?'rotate(180deg)':''}}/></button>{expanded===label&&<div className="m-accordion-body">{label==='Overview'?<p>{product.description||'No description available.'}</p>:attrs.length?attrs.map(a=><div className="m-check-row" key={a.name}><strong>{a.name}</strong><span>{a.value}</span></div>):<p>No specifications available.</p>}</div>}</section>)}
    <div className="m-secondary-actions"><button className="m-secondary" onClick={()=>toggleCompare(product.id)}><GitCompareArrows size={18}/>{compareList.includes(product.id)?'Remove from compare':'Compare products'}</button><button className="m-secondary" onClick={()=>setAsking(true)}><MessageCircle size={18}/>Ask a question</button></div>
    <div className="m-section"><div className="m-section-head"><h2>Related products</h2><Link to="/shop">View all</Link></div><div className="m-rail">{products.filter(p=>p.id!==product.id&&p.categoryId===product.categoryId).slice(0,6).map(p=><ProductTile key={p.id} product={p}/>)}</div></div>
  </div></div><div className="m-sticky-action"><div><span style={{display:'block',fontSize:12,color:'rgb(var(--color-text-muted))'}}>Price</span><strong>{formatPrice(product.price)}</strong></div><button className="m-icon-button" style={{position:'static',border:'1px solid rgb(var(--color-border))'}} onClick={()=>toggleWishlist(product.id)} aria-label="Toggle wishlist"><Heart fill={wishlist.includes(product.id)?'currentColor':'none'}/></button><button className="m-button" disabled={loading || product.stock <= 0} onClick={()=>addToCart(product)}><ShoppingCart size={18}/>Add to cart</button></div>
  <ProductEnquiryModal isOpen={asking} onClose={()=>setAsking(false)} product={product}/>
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

function MobileComparePage(){const {products,compareList,toggleCompare,clearCompare}=useStore();const compared=compareList.map(id=>products.find(p=>p.id===id)).filter(Boolean) as Product[];return <div className="m-page"><div className="m-section-head"><h1 className="m-title">Compare</h1><button className="m-text-button" onClick={clearCompare}>Clear all</button></div><p className="m-subtitle">Your selection is saved in this browser.</p>{!compared.length?<div className="m-empty"><GitCompareArrows size={34}/><h2>Nothing to compare yet</h2><Link className="m-button" to="/shop">Find products</Link></div>:<div className="m-compare-scroll"><div className="m-compare-row"><strong className="m-compare-label">Product</strong>{compared.map(p=><div className="m-compare-product" key={p.id}><button onClick={()=>toggleCompare(p.id)} aria-label={`Remove ${p.name} from comparison`}><X size={18}/></button><MobileProductImage src={p.images[0]} alt=""/><Link to={`/product/${p.slug}`}>{p.name}</Link></div>)}</div>{['Price','Brand','Category',...new Set(compared.flatMap(p=>p.attributes.map(a=>a.name)))].map(field=><div className="m-compare-row" key={field}><strong className="m-compare-label">{field}</strong>{compared.map(p=><span className="m-compare-value" key={p.id}>{field==='Price'?formatPrice(p.price):field==='Brand'?p.brandName:field==='Category'?p.categoryName:p.attributes.find(a=>a.name===field)?.value||'—'}</span>)}</div>)}</div>}</div>}

function MobileBrandsPage(){return <BrandsPage/>}

function MobileBrandPage(){return <BrandPage/>}

function Account(){const auth=useAuth();const [error,setError]=useState('');const navigate=useNavigate();const {theme,toggleTheme}=useStore();return <div className="m-page"><h1 className="m-title">Account</h1>{auth.user?<div className="m-user"><span>{auth.user.name.charAt(0).toUpperCase()}</span><div><strong>{auth.user.name}</strong><small>{auth.user.email}</small></div></div>:<div className="m-account-cta"><p>Sign in to see your orders and account details.</p><Link className="m-button" to="/login">Sign in</Link><Link className="m-outline-button" to="/register">Create account</Link></div>}<div className="m-list">{auth.canAccessAdmin&&<Link className="m-row" to="/admin"><span className="m-row-icon" style={{width:40,height:40}}><Shield size={20}/></span><span className="m-row-copy"><strong>Admin panel</strong><small>Manage catalog, orders & settings</small></span><ChevronRight/></Link>}{[{label:'Orders',to:'/account/orders',Icon:ReceiptText},{label:'Addresses (this browser)',to:'/account/addresses',Icon:MapPin},{label:'Wishlist',to:'/wishlist',Icon:Heart},{label:'Account details',to:'/account/details',Icon:UserRound},{label:'Product requests',to:'/account/requests',Icon:ReceiptText}].filter(({to})=>to!=='/account/addresses' || accountConfig.SHOW_ADDRESSES).map(({label,to,Icon})=><Link className="m-row" to={to} key={to}><Icon size={21}/><span className="m-row-copy"><strong>{label}</strong></span><ChevronRight/></Link>)}<button className="m-row" type="button" onClick={toggleTheme}><span className="m-row-icon" style={{width:40,height:40}}>{theme==='dark'?<Moon size={20}/>:<Sun size={20}/>}</span><span className="m-row-copy"><strong>Appearance</strong><small>{theme==='dark'?'Dark mode · Tap to switch to light':'Light mode · Tap to switch to dark'}</small></span><ChevronRight/></button>{auth.user&&<button className="m-row" type="button" onClick={async()=>{try { await auth.logout(); navigate('/login'); } catch (failure) { setError(errorMessage(failure)); }}}><LogOut size={21}/><span className="m-row-copy"><strong>Logout</strong></span><ChevronRight/></button>}{error&&<p role="alert">{error}</p>}</div></div>}

function MobileAccountLayout(){
  const atIndex=useMatch({path:'/account',end:true});
  if (atIndex) return <Account/>;
  return <div className="m-page m-account-subpage">
    <Link className="m-back" to="/account"><ArrowLeft aria-hidden="true"/> Account</Link>
    <div className="account-ui"><Outlet/></div>
  </div>;
}

export default function MobilePages({screen}:{screen:string}) {
  const { pathname }=useLocation(); const parts=pathname.split('/').filter(Boolean);
  switch(screen){case 'home':return <Home/>;case 'categories':return <Categories index/>;case 'category':return parts.length>2?<Listing pathCategory={parts[1]} pathSubcategory={parts[2]}/>:<Categories/>;case 'shop':return <ShopPage/>;case 'product':return <ProductPage/>;case 'cart':return <Cart/>;case 'wishlist':return <MobileWishlistPage/>;case 'compare':return <MobileComparePage/>;case 'brands':return <MobileBrandsPage/>;case 'brand':return <MobileBrandPage/>;case 'account':return <MobileAccountLayout/>;case 'login':return <AuthScreen key='login' mobile/>;case 'register':return <AuthScreen key='register' mobile register/>;case 'search':return <SearchPage/>;default:return <Listing/>;}
}

