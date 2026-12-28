import { useContext, useMemo } from 'react';
import { ArrowDownRight, ArrowRight, Cpu, Gamepad2, Headphones, Keyboard, Monitor, Mouse, PanelsTopLeft, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProductCard } from '../components/product/ProductCard';
import { CatalogueContext, useStore } from '../context/StoreContext';
import { categoryListingUrl } from '../data/categories';
import './GamingPage.css';

const taggedGamingSubcategories = new Set(['gaming-laptops', 'gaming-monitors', 'mice']);

const gamingLinks = [
  { label: 'Gaming PCs', category: 'laptops', subcategory: 'gaming-laptops', Icon: PanelsTopLeft },
  { label: 'Graphics cards', category: 'graphics-cards', Icon: Cpu },
  { label: 'Gaming processors', category: 'processors', Icon: Cpu },
  { label: 'Gaming monitors', category: 'monitors', subcategory: 'gaming-monitors', Icon: Monitor },
  { label: 'Keyboards & mice', category: 'peripherals', Icon: Keyboard },
  { label: 'Gaming headsets', category: 'peripherals', Icon: Headphones },
  { label: 'Controllers', category: 'peripherals', Icon: Gamepad2 },
  { label: 'Gaming accessories', category: 'peripherals', Icon: Mouse },
];

const categoryCards = [
  { title: 'Gaming PCs', detail: 'Browse the systems currently classified as gaming laptops.', category: 'laptops', subcategory: 'gaming-laptops', image: 'laptops', size: 'wide' },
  { title: 'Graphics cards', detail: 'Explore the graphics hardware in the catalogue.', category: 'graphics-cards', image: 'graphics-cards', size: 'wide' },
  { title: 'Processors', detail: 'Compare desktop processor options.', category: 'processors', image: 'processors', size: 'standard' },
  { title: 'Gaming monitors', detail: 'Browse displays in the gaming monitor collection.', category: 'monitors', subcategory: 'gaming-monitors', image: 'monitors', size: 'standard' },
  { title: 'Keyboards & mice', detail: 'Find mechanical keyboards and gaming mice.', category: 'peripherals', image: 'peripherals', size: 'standard' },
  { title: 'Gaming mice', detail: 'Browse products tagged in the gaming mice collection.', category: 'peripherals', subcategory: 'mice', image: 'peripherals', size: 'standard' },
];

const discovery = [
  { title: 'Entry-level gaming', note: 'Start with the gaming laptop and peripheral collections.', category: 'laptops', subcategory: 'gaming-laptops' },
  { title: 'Mid-range gaming', note: 'Explore processors, memory and storage.', category: 'processors' },
  { title: 'High-performance gaming', note: 'Browse graphics cards and high-refresh displays.', category: 'graphics-cards' },
  { title: 'Enthusiast gaming', note: 'Compare motherboards and the parts around them.', category: 'motherboards' },
];

export function GamingPage() {
  const { products, categories } = useStore();
  const catalogue = useContext(CatalogueContext);
  const categoryFor = (slug: string) => categories.find(category => category.slug === slug);
  const listing = (categorySlug: string, subcategorySlug?: string) => {
    const category = categoryFor(categorySlug);
    if (!category) return '/shop';
    const subcategory = subcategorySlug ? category.subcategories.find(item => item.slug === subcategorySlug) : undefined;
    return categoryListingUrl(category.id, subcategory?.id);
  };
  const gamingProducts = useMemo(() => {
    const gamingSegments = new Set(categories.flatMap(category => category.subcategories
      .filter(subcategory => taggedGamingSubcategories.has(subcategory.slug))
      .map(subcategory => `${category.id}/${subcategory.id}`)));
    return products.filter(product => gamingSegments.has(`${product.categoryId}/${product.subcategoryId ?? ''}`));
  }, [categories, products]);
  const deals = gamingProducts.filter(product => product.originalPrice !== undefined &&
    product.originalPrice > product.price && (product.discountPercent ?? 0) > 0);
  const laptopImage = categoryFor('laptops')?.image || gamingProducts.find(product => product.subcategoryId === 'gaming-laptops')?.images[0];

  if (catalogue.loading || catalogue.error) {
    return <div className="gaming-page"><div className="gaming-status" role={catalogue.error ? 'alert' : 'status'}>
      {catalogue.error || 'Loading gaming catalogue…'} {catalogue.error && <button onClick={catalogue.retry}>Try again</button>}
    </div></div>;
  }

  return <div className="gaming-page">
    <div className="gaming-wrap">
      <section className="gaming-hero" aria-labelledby="gaming-title">
        <div className="gaming-hero-copy">
          <span className="gaming-mark"><Gamepad2 size={17}/> Gaming</span>
          <h1 id="gaming-title">BUILT FOR THE<br/>NEXT LEVEL.</h1>
          <p>Powerful hardware. Precision peripherals. Everything you need to shape your gaming setup.</p>
          <div className="gaming-actions">
            <a className="gaming-action gaming-action-primary" href="#gaming-categories">Explore gaming PCs <ArrowRight size={17}/></a>
            <a className="gaming-action gaming-action-secondary" href="#gaming-gear">Explore gaming gear <ArrowDownRight size={17}/></a>
          </div>
        </div>
        <div className="gaming-hero-image">
          {laptopImage && <img src={laptopImage} alt="Gaming laptop from the existing catalogue" fetchPriority="high"/>}
          <div className="gaming-image-caption"><span>Shridhi Computech</span><span>Gaming hardware</span></div>
        </div>
      </section>

      <nav className="gaming-shortcuts" aria-label="Gaming categories">
        {gamingLinks.map(({ label, category, subcategory, Icon }) => <Link key={label} to={listing(category, subcategory)}>
          <Icon size={15}/><span>{label}</span>
        </Link>)}
      </nav>

      <section id="gaming-categories" className="gaming-section" aria-labelledby="gaming-category-title">
        <div className="gaming-section-head"><div><span className="gaming-kicker">Find your next component</span><h2 id="gaming-category-title">Explore the range</h2></div>
          <Link to={listing('peripherals')}>Browse all gear <ArrowRight size={15}/></Link></div>
        <div className="gaming-category-grid">
          {categoryCards.map(card => {
            const image = categoryFor(card.image)?.image;
            return <Link key={card.title} to={listing(card.category, card.subcategory)} className={`gaming-category-card gaming-category-${card.size}`}>
              {image && <img src={image} alt="" loading="lazy"/>}
              <span className="gaming-category-copy"><strong>{card.title}</strong><small>{card.detail}</small></span>
              <span className="gaming-category-arrow" aria-hidden="true"><ArrowRight size={17}/></span>
            </Link>;
          })}
        </div>
        <p className="gaming-data-note">Gaming PCs currently link to the gaming laptop collection. Desktop systems, headsets and controllers do not have separate catalogue categories yet.</p>
      </section>

      <section id="gaming-gear" className="gaming-section gaming-products" aria-labelledby="gaming-products-title">
        <div className="gaming-section-head"><div><span className="gaming-kicker">Selected from the live catalogue</span><h2 id="gaming-products-title">Gaming hardware</h2></div>
          <span className="gaming-count">{gamingProducts.length} {gamingProducts.length === 1 ? 'product' : 'products'}</span></div>
        {gamingProducts.length ? <div className="gaming-product-grid">{gamingProducts.slice(0, 4).map(product => <ProductCard key={product.id} product={product}/>)}</div>
          : <div className="gaming-empty"><Gamepad2 size={25}/><div><h3>No gaming products are classified yet</h3><p>Products appear here when the catalogue assigns them to a gaming laptop, gaming monitor or gaming mice category.</p></div><Link to={listing('laptops')}>Browse the catalogue <ArrowRight size={15}/></Link></div>}
      </section>

      <section className="gaming-discovery gaming-section" aria-labelledby="gaming-discovery-title">
        <div className="gaming-discovery-intro"><span className="gaming-kicker">A place to begin</span><h2 id="gaming-discovery-title">Choose your direction.</h2><p>Start with the games you play and the parts you want to explore. This guide has no price or performance promises.</p></div>
        <div className="gaming-discovery-list">{discovery.map((item, index) => <Link key={item.title} to={listing(item.category, item.subcategory)}>
          <span className="gaming-discovery-index">0{index + 1}</span><span className="gaming-discovery-copy"><strong>{item.title}</strong><small>{item.note}</small></span><ArrowRight size={18}/>
        </Link>)}</div>
      </section>

      <section className="gaming-deals gaming-section" aria-labelledby="gaming-deals-title">
        <div className="gaming-deals-copy"><span className="gaming-kicker">Catalogue updates</span><h2 id="gaming-deals-title">Deals & bundles</h2>
          {deals.length ? <p>Current gaming discounts from the catalogue.</p> : <p>No gaming products are marked down in the catalogue right now.</p>}
          <div className="gaming-bundle-note"><Sparkles size={16}/><span>Bundles will appear here when they are available in the catalogue.</span></div>
        </div>
        {deals.length ? <div className="gaming-deal-products">{deals.slice(0, 2).map(product => <ProductCard key={product.id} product={product}/>)}</div>
          : <div className="gaming-deals-rule"><span>Live catalogue prices only</span><span>No bundle listings</span></div>}
      </section>

      <section id="gaming-builder" className="gaming-builder">
        <div><span className="gaming-kicker">A future project</span><h2>BUILD YOUR<br/>OWN RIG.</h2><p>Choose your components. Create a machine that matches your goals.</p></div>
        <button type="button" disabled>PC builder · Coming soon</button>
      </section>
    </div>
  </div>;
}
