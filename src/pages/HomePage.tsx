import { Link } from 'react-router-dom';
import { CategorySection } from '../components/home/CategorySection';
import { ProductCard } from '../components/product/ProductCard';
import { CatalogStatus, useProductPage } from '../features/catalog/useCatalog';

function Rail({title,query,href}:{title:string;query:URLSearchParams;href:string}) {
 const result=useProductPage(query);
 return <section className="border-b border-border py-7 sm:py-9"><div className="shop-container"><div className="mb-4 flex items-center justify-between gap-4"><h2 className="text-xl font-bold">{title}</h2><Link className="text-accent" to={href}>View all →</Link></div>{result.loading||result.error?<CatalogStatus {...result}/>:result.data?.products.length?<div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">{result.data.products.map(p=><ProductCard key={p.id} product={p}/>)}</div>:<p>No products available yet.</p>}</div></section>;
}
export function HomePage(){return <div className="min-h-screen"><section className="bg-inverse text-inverse-ink py-12 sm:py-16"><div className="shop-container"><h1 className="text-3xl font-bold sm:text-4xl">Find your next upgrade</h1><p className="my-4">Explore computer hardware and components.</p><Link className="inline-flex rounded-lg bg-primary px-5 py-3 font-semibold text-on-primary" to="/shop">Browse the catalogue</Link></div></section><CategorySection/><Rail title="Discover hardware" query={new URLSearchParams({sort:'featured',limit:'8'})} href="/shop?sort=featured"/><Rail title="New arrivals" query={new URLSearchParams({sort:'newest',limit:'4'})} href="/shop?sort=newest"/><Rail title="Deals" query={new URLSearchParams({deal:'true',sort:'discount',limit:'4'})} href="/shop?deal=true"/></div>}
