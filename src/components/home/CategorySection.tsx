import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useCategoryDirectory } from '../../features/catalog/useCategoryDirectory';
import './CategorySection.css';
export function CategorySection({allCategoriesHref='/shop'}:{allCategoriesHref?:string}) {
 const directory=useCategoryDirectory();
 return <section className="home-categories border-b border-border bg-surface py-7 sm:py-9"><div className="shop-container"><div className="mb-4 flex items-center justify-between gap-4"><h2 id="home-categories-title" className="text-xl font-bold">Shop by Category</h2><Link to={allCategoriesHref} className="flex items-center gap-1 text-xs font-semibold text-accent">All Categories <ArrowRight size={14}/></Link></div><nav className="home-category-row" aria-labelledby="home-categories-title">{directory.map(category=><Link key={category.id} to={category.href} className="home-category-link"><span className="home-category-icon"><category.icon size={32} strokeWidth={1.5}/></span><span className="home-category-label">{category.name}</span></Link>)}</nav></div></section>;
}
