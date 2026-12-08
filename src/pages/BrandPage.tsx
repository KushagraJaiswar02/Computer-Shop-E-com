import { useParams, useSearchParams, Link } from 'react-router-dom';
import { CatalogStatus, PageLinks, useProductPage } from '../features/catalog/useCatalog';
import { ProductCard } from '../components/product/ProductCard';
export function BrandPage(){
 const {brandSlug,brandId,seriesId}=useParams();const brand=brandSlug||brandId||'';const [params]=useSearchParams();
 const query=new URLSearchParams(params);query.set('brand',brand);query.delete('series');
 const result=useProductPage(query);const products=result.data?.products??[];const name=products[0]?.brandName||brand;
 return <div className="shop-container min-h-[60vh] py-8"><Link to="/shop" className="text-accent">← Shop</Link><h1 className="my-4 text-2xl font-bold">{name}</h1>{(seriesId||params.has('series'))&&<p className="mb-4 text-muted">Series filtering is not available; showing all products for this brand.</p>}{result.loading||result.error?<CatalogStatus {...result}/>:products.length?<><p className="mb-4">{result.data?.total} products</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{products.map(p=><ProductCard key={p.id} product={p}/>)}</div></>:<p>No products are available for this brand.</p>}{result.data&&<PageLinks {...result.data}/>}</div>;
}
