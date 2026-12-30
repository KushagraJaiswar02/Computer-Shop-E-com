export type StockStatus = 'in_stock' | 'low_stock' | 'backorder' | 'out_of_stock';

export interface TechnicalAttribute {
  name: string;
  value: string;
  group?: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  price: number;
  originalPrice?: number;
  stock: number;
  attributes: Record<string, string>; // e.g. { "RAM": "32GB", "Storage": "1TB NVMe" }
}

export interface Product {
  /** Identifies generated browser-only fixture data. */
  isDemo?: boolean;
  id: string;
  slug: string;
  name: string;
  brandId: string;
  brandName: string;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string;
  subcategoryName?: string;
  series?: string;
  seriesId?: string;
  seriesName?: string;
  sku: string;
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  rating?: number;
  reviewCount?: number;
  stock: number;
  stockStatus: StockStatus;
  shortDescription: string;
  description: string;
  images: string[];
  media?: { url: string; alt?: string; mediaId?: string }[];
  attributes: TechnicalAttribute[];
  isFeatured?: boolean;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  isDeal?: boolean;
  dealEndsAt?: string; // ISO date string
  warrantyMonths: number;
  compatibleAccessories?: string[]; // IDs of related compatible products
  createdAt: string;
}

export interface Subcategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  iconName: string;
  image: string;
  subcategories: Subcategory[];
  featuredTechSpecs?: string[]; // key filters to highlight for this category
}

export interface Series {
  id: string;
  name: string;
  slug: string;
  brandId: string;
  tagline?: string;
  description?: string;
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  description: string;
  seriesList: Series[];
  productCount?: number;
}

export interface Review {
  id: string;
  productId: string;
  authorName: string;
  rating: number;
  date: string;
  verifiedBuyer: boolean;
  title: string;
  comment: string;
  systemConfig?: string; // e.g. "Ryzen 7 7800X3D + RTX 4080 Build"
}

export type HeroMode = 'home' | 'shop' | 'gaming' | 'hot_deals' | 'brands' | 'new_arrivals';

export interface CartItem {
  product: Product;
  quantity: number;
  selectedVariantId?: string;
  unitPrice: number;
  lineTotal?: number;
}

export interface WishlistItem {
  productId: string;
  addedAt: string;
}

export interface HeroSlide {
  id: string;
  heroMode?: HeroMode;
  useCustomCopy?: boolean;
  useCustomImage?: boolean;
  title: string;
  description: string;
  eyebrow?: string;
  imageUrl: string;
  mobileImageUrl?: string;
  imageAlt?: string;
  imagePosition: string;
  textPosition: 'left' | 'right';
  ctaLabel: string;
  ctaUrl: string;
  isActive: boolean;
  sortOrder: number;
}

export interface AnnouncementConfig {
  enabled: boolean;
  text: string;
  highlightText?: string;
  linkText?: string;
  linkUrl?: string;
}

export type HomepageSectionType = 
  | 'hero'
  | 'categories'
  | 'featured_products'
  | 'deals'
  | 'bestsellers'
  | 'new_arrivals'
  | 'brands'
  | 'reviews'
  | 'trust_support';

export interface HomepageSection {
  id: HomepageSectionType;
  title: string;
  subtitle?: string;
  enabled: boolean;
  order: number;
  itemLimit?: number;
}

export interface HomepageConfig {
  announcement: AnnouncementConfig;
  heroSlides: HeroSlide[];
  heroIntervalMs: number;
  sections: HomepageSection[];
  featuredProductIds: string[];
  dealProductIds: string[];
  bestsellerProductIds: string[];
}

export interface CustomerAddress {
  id: string;
  fullName: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  phone: string;
  isDefault: boolean;
}

export interface OrderItem {
  productId: string;
  productName: string;
  sku: string;
  image: string;
  price: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  date: string;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  shippingAddress: CustomerAddress;
  status: 'Pending' | 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled';
  paymentMethod: 'upi_demo' | 'card_demo' | 'wire_transfer' | 'in_store_pickup' | 'cod';
  paymentStatus: 'Simulated Paid' | 'Payment Pending' | 'Demo Success' | 'Demo Confirmed';
  trackingNumber?: string;
  estimatedDelivery?: string;
}

export interface HardwareEnquiry {
  id: string;
  createdAt: string;
  customerName: string;
  email: string;
  phone?: string;
  companyName?: string;
  enquiryType: 'product_question' | 'custom_pc_build' | 'bulk_procurement' | 'compatibility_check' | 'component_availability';
  targetBudget?: string;
  message: string;
  status: 'New' | 'Under Review' | 'Quotation Sent' | 'Resolved';
  product?: { id: string; name: string; sku: string; priceMinor: number; imageUrl?: string };
  /** Staff only. */
  note?: string;
  updatedAt?: string;
  hasAccount?: boolean;
}

export interface FilterState {
  searchQuery: string;
  category: string;
  subcategory: string;
  brand: string;
  series: string;
  minPrice: number;
  maxPrice: number;
  stockOnly: boolean;
  attributeFilters: Record<string, string[]>;
  sortBy: 'featured' | 'price-asc' | 'price-desc' | 'newest' | 'rating' | 'discount';
}
