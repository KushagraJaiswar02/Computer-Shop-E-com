import { Link } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
export function BrandsPage(){
 const {brands}=useStore();
 return <div className="shop-container min-h-[60vh] py-8"><h1 className="text-2xl font-bold">Brands</h1><p className="my-4 text-muted">Brands shown here are from the first featured-sorted catalogue page. Search the catalogue to find other brands.</p>{brands.length?<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{brands.map(b=><Link className="rounded-lg border border-border bg-surface p-4 font-semibold" to={`/brands/${encodeURIComponent(b.slug)}`} key={b.id}>{b.name}</Link>)}</div>:<p>No featured brands are available yet.</p>}<Link className="mt-5 inline-block text-accent" to="/shop">Browse all products →</Link></div>;
}
