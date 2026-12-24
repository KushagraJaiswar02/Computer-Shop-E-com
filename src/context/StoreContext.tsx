import { api } from '../services/api';
type BannerSettings = Pick<HomepageConfig, 'heroSlides' | 'heroIntervalMs'>;
import { useCart } from '../features/cart/useCart';
import { authorize, audit, currentAdminUser } from '../services/admin/mockAdmin';
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import {
  Product,
  Category,
  Brand,

  HomepageConfig,
  Order,
  HardwareEnquiry,
  HeroMode,
} from '../types';
import {
  INITIAL_PRODUCTS,
  INITIAL_CATEGORIES,
  INITIAL_BRANDS,
  DEFAULT_HOMEPAGE_CONFIG,
  SAMPLE_ORDERS,
} from '../data/mockData';
import { brands as fetchBrands } from '../services/catalog';
import { adminConfig } from '../config/admin';
import { makeDemoCatalog } from '../demo/catalog';
import { createDemoEnquiries, createDemoOrders } from '../demo/activity';

import { categories as loadCategories, productsPage, bySlug } from '../services/catalog';
import { useLocation } from 'react-router-dom';
import { useCatalogRequest } from '../features/catalog/useCatalog';

async function loadPublicCatalogue() {
  const [page, categories] = await Promise.all([productsPage(new URLSearchParams({limit:'24',sort:'featured'})), loadCategories()]);
  const products = page.products;
  const brands = new Map<string, Brand>();
  for (const p of products) {
    if (!brands.has(p.brandId)) brands.set(p.brandId, {
      id: p.brandId, slug: p.brandId, name: p.brandName, description: '', seriesList: [],
    });
  }
  return { products, categories, brands: [...brands.values()] };
}

export const CatalogueContext = createContext({ loading: true, error: undefined as string | undefined, retry: () => {} });
export function PublicCatalogueProvider({ children }: { children: ReactNode }) {
  const store = useBaseStore();
  const result = useCatalogRequest('catalogue', loadPublicCatalogue);
  const pathname = useLocation().pathname;
  const selectedIds = pathname === '/wishlist' ? store.wishlist : pathname === '/compare' ? store.compareList : [];
  const selectedKey = JSON.stringify(selectedIds);
  const [selected, setSelected] = useState<Product[]>([]);
  useEffect(() => {
    let active = true;
    const ids = JSON.parse(selectedKey) as string[];
    Promise.all(ids.map(id => bySlug(id))).then(rows => { if (active) setSelected(rows.filter((p): p is Product => p !== null)); }).catch(() => { if (active) setSelected([]); });
    return () => { active = false; };
  }, [selectedKey]);
  const base = result.data ?? { products: [], categories: [], brands: [] };
  const catalogue = {...base, products: [...new Map([...base.products, ...selected].map(p => [p.id,p])).values()]};
  return <CatalogueContext.Provider value={result}><StoreContext.Provider value={{...store, ...catalogue}}>
    {children}
  </StoreContext.Provider></CatalogueContext.Provider>;
}

interface StoreContextType {
  // Theme
  theme: 'light' | 'dark';
  toggleTheme: () => void;

  // Catalog
  products: Product[];
  categories: Category[];
  brands: Brand[];
  addProduct: (product: Product) => void;
  updateProduct: (id: string, updated: Partial<Product>) => void;
  deleteProduct: (id: string) => void;

  // Cart
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean | ((prev: boolean) => boolean)) => void;

  // Wishlist
  wishlist: string[]; // product IDs
  toggleWishlist: (productId: string) => void;
  removeFromWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;

  // Compare
  compareList: string[]; // up to 4 product IDs
  toggleCompare: (productId: string) => void;
  clearCompare: () => void;
  isInCompare: (productId: string) => boolean;

  // Homepage Config (Admin editable!)
  homepageConfig: HomepageConfig;
  updateHomepageConfig: (newConfig: Partial<HomepageConfig>) => void;
  publishBanners: (settings: BannerSettings) => Promise<void>;
  resetHomepageConfig: () => void;

  // Orders
  orders: Order[];
  createOrder: (order: Omit<Order, 'id' | 'orderNumber' | 'date'>) => Order;

  // Enquiries
  enquiries: HardwareEnquiry[];
  submitEnquiry: (enquiry: Omit<HardwareEnquiry, 'id' | 'createdAt' | 'status'>) => void;

  // Shortcuts & UI focus
  isShortcutsModalOpen: boolean;
  setIsShortcutsModalOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  focusedProductId: string | null;
  setFocusedProductId: (id: string | null) => void;
  searchInputRef: React.RefObject<HTMLInputElement> | null;
  registerSearchInputRef: (ref: React.RefObject<HTMLInputElement>) => void;
  focusSearch: () => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

const LOCAL_STORAGE_KEYS = {
  THEME: 'compshop_theme',
  WISHLIST: 'compshop_wishlist',
  COMPARE: 'compshop_compare',
  HOMEPAGE: 'compshop_homepage_config_v3',
  PRODUCTS: 'compshop_custom_products',
  ORDERS: 'compshop_orders',
  ENQUIRIES: 'compshop_enquiries',
};

const defaultHeroImageMigrations: Record<string, string> = {
  'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=1200&q=80': 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=2000&q=85',
  'https://images.unsplash.com/photo-1555680202-c86f0e12f086?auto=format&fit=crop&w=1200&q=80': 'https://images.unsplash.com/photo-1555680202-c86f0e12f086?auto=format&fit=crop&w=2000&q=85',
  'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=1200&q=80': 'https://images.unsplash.com/photo-1691580438246-a6e5cb35ca05?auto=format&fit=crop&w=2000&q=85',
};

const legacyDefaultHomepageSectionOrder: Record<string, number> = {
  hero: 0,
  categories: 1,
  featured_products: 2,
  deals: 3,
  bestsellers: 4,
  new_arrivals: 5,
  brands: 6,
  reviews: 7,
  trust_support: 8,
};

const previousDefaultHomepageSectionOrder: Record<string, number> = {
  hero: 0,
  deals: 1,
  brands: 2,
  categories: 3,
  featured_products: 4,
  bestsellers: 5,
  new_arrivals: 6,
  reviews: 7,
  trust_support: 8,
};

const referenceHomepageSectionOrder: Record<string, number> = {
  hero: 0,
  brands: 1,
  new_arrivals: 2,
  deals: 3,
  featured_products: 4,
  bestsellers: 5,
  categories: 6,
  reviews: 7,
  trust_support: 8,
};

const heroModeSequence: HeroMode[] = ['hot_deals', 'brands', 'new_arrivals', 'home', 'shop', 'gaming'];
const legacyDefaultHeroSlides = [
  {
    title: 'High-Performance Gaming Laptops & Workstations',
    description: 'Explore powerful gaming laptops built for demanding play and creative work.',
    ctaLabel: 'Shop gaming laptops',
    ctaUrl: '/category/laptops',
    imageFragment: 'photo-1603302576837-37561b2e2302',
  },
  {
    title: 'High-Efficiency Desktop Processors & Motherboards',
    description: 'Choose the core components for your next custom PC build.',
    ctaLabel: 'Shop processors',
    ctaUrl: '/category/processors',
    imageFragment: 'photo-1555680202-c86f0e12f086',
  },
  {
    title: 'Fast OLED & High-Refresh Gaming Monitors',
    description: 'Find a display with smooth motion and detail for work and gaming.',
    ctaLabel: 'Shop monitors',
    ctaUrl: '/category/monitors',
    imageFragment: 'photo-1691580438246-a6e5cb35ca05',
  },
];

const normalizeHomepageConfig = (stored: any): HomepageConfig => {
  const base = DEFAULT_HOMEPAGE_CONFIG;
  const slides = Array.isArray(stored?.heroSlides) ? stored.heroSlides : base.heroSlides;
  const sections = Array.isArray(stored?.sections) ? stored.sections : base.sections;
  const hasLegacyDefaultOrder = sections.length === Object.keys(legacyDefaultHomepageSectionOrder).length &&
    sections.every((section: any) => legacyDefaultHomepageSectionOrder[section.id] === section.order);
  const hasPreviousDefaultOrder = sections.length === Object.keys(previousDefaultHomepageSectionOrder).length &&
    sections.every((section: any) => previousDefaultHomepageSectionOrder[section.id] === section.order);
  return {
    ...base,
    ...stored,
    announcement: stored?.announcement?.text === 'Free shipping on orders over ₹2,999 | Genuine brand warranty support on all components'
      ? { ...stored.announcement, text: base.announcement.text, highlightText: 'STORE DEMO' }
      : stored?.announcement || base.announcement,
    heroIntervalMs: Number.isFinite(stored?.heroIntervalMs) ? stored.heroIntervalMs : base.heroIntervalMs,
    sections: sections.map((section: any) => ({
      ...section,
      order: hasLegacyDefaultOrder || hasPreviousDefaultOrder
        ? referenceHomepageSectionOrder[section.id] ?? section.order
        : section.order,
    })),
    heroSlides: slides.map((slide: any, index: number) => {
      const matchingDefaultImage = Object.keys(defaultHeroImageMigrations).find(imageUrl => slide.imageUrl === imageUrl);
      const migratedImageUrl = matchingDefaultImage ? defaultHeroImageMigrations[matchingDefaultImage] : slide.imageUrl || '';
      const legacySlide = legacyDefaultHeroSlides[index];
      const isUnchangedLegacySlide = legacySlide && slide.title === legacySlide.title &&
        slide.description === legacySlide.description && slide.ctaLabel === legacySlide.ctaLabel &&
        slide.ctaUrl === legacySlide.ctaUrl;
      const heroMode: HeroMode = heroModeSequence.includes(slide.heroMode) ? slide.heroMode : heroModeSequence[index % heroModeSequence.length];
      const modeTemplate = base.heroSlides.find((item: any) => item.heroMode === heroMode) || base.heroSlides[index % base.heroSlides.length];
      const imageUrl = isUnchangedLegacySlide && migratedImageUrl.includes(legacySlide.imageFragment)
        ? modeTemplate.imageUrl
        : migratedImageUrl;
      return {
        ...slide,
        ...(isUnchangedLegacySlide ? {
          title: modeTemplate.title,
          description: modeTemplate.description,
          eyebrow: modeTemplate.eyebrow,
          ctaLabel: modeTemplate.ctaLabel,
          ctaUrl: modeTemplate.ctaUrl,
        } : {}),
        heroMode,
        id: slide.id || `slide-${index + 1}`,
        title: slide.title || '',
        description: slide.description ?? slide.subtitle ?? '',
        eyebrow: slide.eyebrow ?? slide.badge ?? '',
        imageUrl: slide.useCustomImage ? imageUrl : modeTemplate.imageUrl,
        mobileImageUrl: slide.mobileImageUrl || '',
        imageAlt: matchingDefaultImage?.includes('photo-1527443224154-c4a3942d3acf')
          ? 'Gaming monitor, keyboard and mouse on a gaming desk'
          : slide.imageAlt || slide.title || '',
        imagePosition: slide.imagePosition || 'center center',
        textPosition: slide.textPosition === 'right' ? 'right' : 'left',
        ctaLabel: slide.ctaLabel ?? slide.ctaText ?? '',
        ctaUrl: slide.ctaUrl ?? slide.ctaLink ?? '/',
        isActive: Boolean(slide.isActive),
        sortOrder: Number.isFinite(slide.sortOrder) ? slide.sortOrder : index,
      };
    }).concat(base.heroSlides.filter(item => !slides.some((slide: any) => slide.heroMode === item.heroMode || slide.id === item.id))),
  };
};

export const StoreProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const demoCatalog = React.useMemo(() => {
    const cleared = localStorage.getItem('compshop_demo_cleared') === '1';
    return adminConfig.DEMO_MODE && !cleared ? makeDemoCatalog(INITIAL_PRODUCTS, INITIAL_CATEGORIES, INITIAL_BRANDS) : null;
  }, []);
  // Initialize synchronously so StrictMode cannot overwrite a saved preference.
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.THEME); if (saved === 'dark' || saved === 'light') return saved; } catch { /* Use system preference when storage is unavailable. */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      try { if (localStorage.getItem(LOCAL_STORAGE_KEYS.THEME)) return; } catch { /* Follow the system. */ }
      setTheme(media.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const toggleTheme = () => {
    setTheme(prev => { const next = prev === 'light' ? 'dark' : 'light'; try { localStorage.setItem(LOCAL_STORAGE_KEYS.THEME, next); } catch { /* Keep the choice for this session. */ } return next; });
  };

  // Products
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.PRODUCTS);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse saved products', e);
      }
    }
    return demoCatalog?.products || INITIAL_PRODUCTS;
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }, [products]);

  const addProduct = (prod: Product) => {
    const user = authorize('products.write');
    audit(user, 'product', prod.id, 'create', null, prod);
    setProducts(prev => [prod, ...prev]);
  };

  const updateProduct = (id: string, updated: Partial<Product>) => {
    const user = authorize('products.write');
    const before = products.find(p => p.id === id);
    if (!before) return;
    audit(user, 'product', id, 'update', before, { ...before, ...updated });
    setProducts(prev => prev.map(p => (p.id === id ? { ...p, ...updated } : p)));
  };

  const deleteProduct = (id: string) => {
    const user = authorize('products.write');
    const before = products.find(p => p.id === id);
    if (!before) return;
    const archived = JSON.parse(localStorage.getItem('compshop_archived_products') || '[]');
    localStorage.setItem('compshop_archived_products', JSON.stringify([before, ...archived]));
    audit(user, 'product', id, 'archive', before, null);
    setProducts(prev => prev.filter(p => p.id !== id));
  };

  const categories = demoCatalog?.categories || INITIAL_CATEGORIES;
  const [liveBrands, setLiveBrands] = useState<Brand[] | null>(null);
  useEffect(() => {
    if (demoCatalog) return;
    let active = true;
    fetchBrands()
      .then(rows => {
        if (!active || !rows.length) return;
        const byId = new Map<string, Brand>();
        for (const b of INITIAL_BRANDS) byId.set(b.id, b);
        for (const b of rows) byId.set(b.id, b);
        setLiveBrands(Array.from(byId.values()));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [demoCatalog]);
  const brands = demoCatalog?.brands || liveBrands || INITIAL_BRANDS;

  // Cart
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Wishlist - defaults to empty as required
  const [wishlist, setWishlist] = useState<string[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.WISHLIST);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse wishlist', e);
      }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.WISHLIST, JSON.stringify(wishlist));
  }, [wishlist]);

  const toggleWishlist = (productId: string) => {
    setWishlist(prev =>
      prev.includes(productId) ? prev.filter(id => id !== productId) : [...prev, productId]
    );
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);
  const removeFromWishlist = (productId: string) => {
    setWishlist(current => current.filter(id => id !== productId));
  };

  // Compare
  const [compareList, setCompareList] = useState<string[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.COMPARE);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse compare list', e);
      }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.COMPARE, JSON.stringify(compareList));
  }, [compareList]);

  const toggleCompare = (productId: string) => {
    setCompareList(prev => {
      if (prev.includes(productId)) {
        return prev.filter(id => id !== productId);
      }
      if (prev.length >= 4) {
        alert('You can compare a maximum of 4 hardware components at once.');
        return prev;
      }
      return [...prev, productId];
    });
  };

  const clearCompare = () => setCompareList([]);
  const isInCompare = (productId: string) => compareList.includes(productId);

  // Homepage Config (Admin configurable, reflected live on storefront)
  const [homepageConfig, setHomepageConfig] = useState<HomepageConfig>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.HOMEPAGE);
    if (saved) {
      try {
        return normalizeHomepageConfig(JSON.parse(saved));
      } catch (e) {
        console.error('Failed to parse homepage config', e);
      }
    }
    return DEFAULT_HOMEPAGE_CONFIG;
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.HOMEPAGE, JSON.stringify(homepageConfig));
  }, [homepageConfig]);

  const [published, setPublished] = useState<{revision:number; settings:BannerSettings | null} | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<NonNullable<typeof published>>('/api/banners','GET',undefined,controller.signal)
      .then(data => { if (!controller.signal.aborted) setPublished(data); }).catch(() => {});
    return () => controller.abort();
  }, []);
  const storefrontConfig = React.useMemo(() => ({...homepageConfig, ...published?.settings}), [homepageConfig, published]);
  const publishBanners = async (settings: BannerSettings) => {
    if (!published) throw new Error('Banner settings could not be loaded. Reload and try again.');
    const {revision} = await api<{revision:number}>('/api/admin/banners','PATCH',{revision:published.revision, settings});
    setPublished({revision, settings});
  };
  const updateHomepageConfig = (newConfig: Partial<HomepageConfig>) => {
    const mockUser = currentAdminUser();
    if (mockUser) {
      const user = authorize('banners.write');
      audit(user, 'homepage', 'config', 'update', homepageConfig, { ...homepageConfig, ...newConfig });
    }
    setHomepageConfig(prev => ({ ...prev, ...newConfig }));
  };

  const resetHomepageConfig = () => {
    const mockUser = currentAdminUser();
    if (mockUser) {
      const user = authorize('banners.write');
      audit(user, 'homepage', 'config', 'reset', homepageConfig, DEFAULT_HOMEPAGE_CONFIG);
    }
    setHomepageConfig(DEFAULT_HOMEPAGE_CONFIG);
  };

  // Orders
  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.ORDERS);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse orders', e);
      }
    }
    return adminConfig.DEMO_MODE ? createDemoOrders(products.length ? products : (demoCatalog?.products || INITIAL_PRODUCTS)) : SAMPLE_ORDERS;
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.ORDERS, JSON.stringify(orders));
  }, [orders]);

  const createOrder = (orderData: Omit<Order, 'id' | 'orderNumber' | 'date'>): Order => {
    const newOrder: Order = {
      ...orderData,
      id: `ord-${Math.floor(100000 + Math.random() * 900000)}`,
      orderNumber: `CS-${Math.floor(100000 + Math.random() * 900000)}`,
      date: new Date().toISOString(),
    };
    setOrders(prev => [newOrder, ...prev]);
    return newOrder;
  };

  // Enquiries
  const [enquiries, setEnquiries] = useState<HardwareEnquiry[]>(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS.ENQUIRIES);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Failed to parse enquiries', e);
      }
    }
    if (adminConfig.DEMO_MODE) return createDemoEnquiries();
    return [
      {
        id: 'enq-001',
        createdAt: '2024-10-22T10:14:00Z',
        customerName: 'Karan Sharma',
        email: 'karan.sharma@example.com',
        phone: '+91 98765 12345',
        companyName: 'Apex Creative Studio',
        enquiryType: 'custom_pc_build',
        targetBudget: '₹1,50,000 - ₹2,00,000',
        message: 'Looking for a custom workstation build for 4K video editing in DaVinci Resolve and Blender 3D rendering.',
        status: 'In Review',
      },
      {
        id: 'enq-002',
        createdAt: '2024-10-23T15:40:00Z',
        customerName: 'Priya Nair',
        email: 'priya.nair@example.com',
        phone: '+91 98450 67890',
        companyName: 'TechVibe Solutions',
        enquiryType: 'bulk_procurement',
        targetBudget: '₹5,00,000+',
        message: 'Requesting quote for 5 units of high-performance laptops for engineering development team.',
        status: 'New',
      },
    ];
  });

  useEffect(() => {
    localStorage.setItem(LOCAL_STORAGE_KEYS.ENQUIRIES, JSON.stringify(enquiries));
  }, [enquiries]);

  const submitEnquiry = (enquiryData: Omit<HardwareEnquiry, 'id' | 'createdAt' | 'status'>) => {
    const newEnquiry: HardwareEnquiry = {
      ...enquiryData,
      id: `enq-${Math.floor(1000 + Math.random() * 9000)}`,
      createdAt: new Date().toISOString(),
      status: 'New',
    };
    setEnquiries(prev => [newEnquiry, ...prev]);
  };

  // Keyboard navigation & search focus
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [focusedProductId, setFocusedProductId] = useState<string | null>(null);
  const [searchInputRefState, setSearchInputRefState] = useState<React.RefObject<HTMLInputElement> | null>(null);

  const registerSearchInputRef = (ref: React.RefObject<HTMLInputElement>) => {
    setSearchInputRefState(ref);
  };

  const focusSearch = () => {
    window.dispatchEvent(new Event('storefront-search-open'));
    requestAnimationFrame(() => {
      searchInputRefState?.current?.focus();
      searchInputRefState?.current?.select();
    });
  };

  return (
    <StoreContext.Provider
      value={{
        theme,
        toggleTheme,
        products,
        categories,
        brands,
        addProduct,
        updateProduct,
        deleteProduct,
        isCartOpen,
        setIsCartOpen,
        wishlist,
        toggleWishlist,
        removeFromWishlist,
        isInWishlist,
        compareList,
        toggleCompare,
        clearCompare,
        isInCompare,
        homepageConfig: storefrontConfig,
        publishBanners,
        updateHomepageConfig,
        resetHomepageConfig,
        orders,
        createOrder,
        enquiries,
        submitEnquiry,
        isShortcutsModalOpen,
        setIsShortcutsModalOpen,
        focusedProductId,
        setFocusedProductId,
        searchInputRef: searchInputRefState,
        registerSearchInputRef,
        focusSearch,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export const useBaseStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};

export const useStore = () => ({ ...useBaseStore(), ...useCart() });
