import { useMemo, type CSSProperties } from 'react';
import { useStore } from '../../context/StoreContext';
import type { Product, Series } from '../../types';
import { formatPrice } from '../../lib/utils';
import { getSeriesForBrand, BrandSeriesCount } from '../catalog/seriesUtils';
import asusLogo from '../../assets/brands/asus.svg?raw';
import lenovoLogo from '../../assets/brands/lenovo.svg?raw';
import msiLogo from '../../assets/brands/msi.svg?raw';
import amdLogo from '../../assets/brands/amd.svg?raw';
import intelLogo from '../../assets/brands/intel.svg?raw';
import corsairLogo from '../../assets/brands/corsair.svg?raw';
import samsungLogo from '../../assets/brands/samsung.svg?raw';
import dellLogo from '../../assets/brands/dell.svg?raw';

interface BrandIdentity {
  name: string;
  slug: string;
  logo: string;
  hoverColor: string;
  accentColor: string;
  tagline: string;
  heroSrc?: string;
  cardSrc?: string;
  darkHoverColor: string;
}

export interface BrandCategoryLink {
  id: string;
  name: string;
}

export interface BrandPriceRange {
  min: number;
  max: number;
  formatted: string;
}

export interface BrandDirectoryEntry extends BrandIdentity {
  id: string;
  description: string;
  series: Series[];
  seriesList: BrandSeriesCount[];
  count: number;
  lowestPrice?: number;
  priceRange?: BrandPriceRange;
  productImage?: string;
  categories: string[];
  categoryLinks: BrandCategoryLink[];
  topProducts: Product[];
}

interface Manufacturer {
  color: string;
  highlight: string;
  logo?: string;
  tagline?: string;
  heroSrc?: string;
  cardSrc?: string;
}

const manufacturers: Record<string, Manufacturer> = {
  asus: { color: '#000000', highlight: '#f8fafc', logo: asusLogo, tagline: 'Republic of Gamers' },
  lenovo: { color: '#E2231A', highlight: '#ff6b63', logo: lenovoLogo, tagline: 'Legion & ThinkPad' },
  msi: { color: '#FF0000', highlight: '#ff6666', logo: msiLogo, tagline: 'MEG, MAG & SUPRIM' },
  amd: { color: '#ED1C24', highlight: '#ff6870', logo: amdLogo, tagline: 'Ryzen & Radeon' },
  intel: { color: '#0071C5', highlight: '#60baff', logo: intelLogo, tagline: 'Core & Core Ultra' },
  corsair: { color: '#231F20', highlight: '#f8fafc', logo: corsairLogo, tagline: 'Vengeance & Dominator' },
  samsung: { color: '#1428A0', highlight: '#a5b4fc', logo: samsungLogo, tagline: '990 PRO NVMe' },
  dell: { color: '#007DB8', highlight: '#64c8f3', logo: dellLogo, tagline: 'Alienware M-Series' },
  'thermal-grizzly': { color: '#E54225', highlight: '#ff8c76' },
  kingston: { color: '#C8102E', highlight: '#ff8398' },
  logitech: { color: '#00B8FC', highlight: '#64d5ff' },
  hp: { color: '#0096D6', highlight: '#69ccf6' },
  acer: { color: '#83B81A', highlight: '#a9d95c' },
};

const neutral: Manufacturer = { color: '#475569', highlight: '#cbd5e1' };
const manufacturerFor = (slug: string) => manufacturers[slug] ?? neutral;

export const manufacturerStyle = (slug: string): CSSProperties => {
  const { color, highlight } = manufacturerFor(slug);
  return { '--maker-color': color, '--maker-highlight': highlight } as CSSProperties;
};

// Store content stays authoritative, including administrator edits and product counts.
export const useBrandDirectory = (): BrandDirectoryEntry[] => {
  const { brands, products, categories } = useStore();
  return useMemo(() => brands.map(brand => {
    const identity = manufacturerFor(brand.slug);
    const brandProducts = products.filter(product => product.brandId === brand.id);
    const prices = brandProducts.map(product => product.price).filter(price => Number.isFinite(price) && price >= 0);

    let priceRange: BrandPriceRange | undefined = undefined;
    if (prices.length > 0) {
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      const formatted = min === max ? formatPrice(min) : `${formatPrice(min)} \u2013 ${formatPrice(max)}`;
      priceRange = { min, max, formatted };
    }

    const categoryMap = new Map<string, string>();
    brandProducts.forEach(product => {
      const cat = categories.find(c => c.id === product.categoryId);
      const name = cat?.name || product.categoryName;
      const id = cat?.id || product.categoryId;
      if (id && name) {
        categoryMap.set(id, name);
      }
    });
    const categoryLinks: BrandCategoryLink[] = Array.from(categoryMap.entries()).map(([id, name]) => ({ id, name }));

    const topProducts = [...brandProducts]
      .sort((a, b) => {
        if (a.isFeatured && !b.isFeatured) return -1;
        if (!a.isFeatured && b.isFeatured) return 1;
        if (a.isBestseller && !b.isBestseller) return -1;
        if (!a.isBestseller && b.isBestseller) return 1;
        const rA = a.rating ?? 0;
        const rB = b.rating ?? 0;
        if (rB !== rA) return rB - rA;
        return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
      })
      .slice(0, 4);

    const seriesList = getSeriesForBrand(brandProducts, brand.id);

    return {
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      logo: identity.logo || '',
      hoverColor: identity.color,
      accentColor: identity.color,
      tagline: identity.tagline || '',
      heroSrc: identity.heroSrc,
      cardSrc: identity.cardSrc,
      darkHoverColor: identity.highlight,
      description: brand.description,
      series: brand.seriesList,
      seriesList,
      count: brandProducts.length,
      lowestPrice: prices.length ? Math.min(...prices) : undefined,
      priceRange,
      productImage: brandProducts.find(product => product.images[0])?.images[0],
      categories: categoryLinks.map(c => c.name),
      categoryLinks,
      topProducts,
    };
  }), [brands, products, categories]);
};
