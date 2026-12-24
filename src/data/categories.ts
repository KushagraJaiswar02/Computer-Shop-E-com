import { Laptop, CircuitBoard, Cpu, MemoryStick, HardDrive, Monitor, Keyboard, createLucideIcon, type LucideIcon } from 'lucide-react';
import type { Category, Product } from '../types';

export interface CategoryConfig {
  name: string;
  slug: string;
  icon: LucideIcon;
  accentColor: string;
  imageSrc?: string;
  featured?: boolean;
  subcategories?: { name: string; slug: string }[];
}

const GraphicsCard = createLucideIcon('GraphicsCard', [
  ['path', { d: 'M2 5h2v14M4 7h17v10H4m4 0v2h8v-2', key: 'board' }],
  ['circle', { cx: '9', cy: '12', r: '2', key: 'left-fan' }],
  ['circle', { cx: '16', cy: '12', r: '2', key: 'right-fan' }],
]);

const icons: Record<string, LucideIcon> = {
  laptops: Laptop, 'graphics-cards': GraphicsCard, processors: Cpu, 'memory-ram': MemoryStick,
  'storage-ssd': HardDrive, motherboards: CircuitBoard, monitors: Monitor, peripherals: Keyboard,
};

export const categoryIcon = (slug: string): LucideIcon => icons[slug] ?? CircuitBoard;

export interface CategoryDirectoryEntry extends Omit<CategoryConfig, 'subcategories'> {
  id: string;
  description: string;
  count: number;
  href: string;
  subcategories: { id: string; slug: string; name: string; count: number; href: string }[];
}

export const categoryListingUrl = (categoryId: string, subcategoryId?: string): string => {
  const params = new URLSearchParams({ category: categoryId });
  if (subcategoryId) params.set('subcategory', subcategoryId);
  return `/shop?${params.toString()}`;
};

export const buildCategoryDirectory = (products: Product[], catalog: Category[]): CategoryDirectoryEntry[] => catalog.map(category => {
  const items = products.filter(p => p.categoryId === category.id);
  return { id: category.id, slug: category.slug, name: category.name, description: category.description,
    icon: icons[category.slug] ?? CircuitBoard, accentColor: 'rgb(var(--color-category-accent))',
    count: items.length, href: categoryListingUrl(category.id),
    subcategories: category.subcategories.map(sub => ({ ...sub, count: items.filter(p => p.subcategoryId === sub.id).length,
      href: categoryListingUrl(category.id, sub.id) })) };
});
