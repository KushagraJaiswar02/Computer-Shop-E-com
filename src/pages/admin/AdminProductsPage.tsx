import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { useLoad } from '../../features/checkout/Orders';
import type { Brand } from '../../types';
import { BrandEditorModal } from '../../components/admin/BrandEditorModal';
import { ProductMediaUploader, type MediaItemValue } from '../../components/admin/MediaManager';
import {
  AdminButton,
  AdminModal,
  EmptyState,
  Field,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
} from './AdminUi';

type Attribute = { name: string; value: string; group?: string };
type Product = {
  id: string;
  slug: string;
  name: string;
  sku: string;
  brandId: string;
  brandName: string;
  categoryId: string;
  categoryName?: string;
  subcategoryId: string | null;
  subcategoryName?: string;
  series?: string | null;
  priceMinor: number;
  originalPriceMinor: number | null;
  stock: number;
  reserved: number;
  published: boolean;
  archived: boolean;
  images: string[];
  media?: { url: string; alt?: string; mediaId?: string }[];
  attributes: Attribute[];
  description: string;
  shortDescription: string;
  warrantyMonths?: number;
  isFeatured?: boolean;
  allowBackorder?: boolean;
  createdAt: string;
  updatedAt: string;
};

type Category = {
  id: string;
  name: string;
  featuredTechSpecs?: string[];
  subcategories: Category[];
};

type SpecRow = { name: string; value: string; group: string };

type Form = {
  name: string;
  sku: string;
  brandName: string;
  brandId: string;
  series: string;
  categoryId: string;
  subcategoryId: string;
  price: string;
  compare: string;
  description: string;
  shortDescription: string;
  media: MediaItemValue[];
  attributes: SpecRow[];
  warrantyMonths: string;
  isFeatured: boolean;
  allowBackorder: boolean;
};

const blank: Form = {
  name: '',
  sku: '',
  brandName: '',
  brandId: '',
  series: '',
  categoryId: '',
  subcategoryId: '',
  price: '',
  compare: '',
  description: '',
  shortDescription: '',
  media: [],
  attributes: [],
  warrantyMonths: '12',
  isFeatured: false,
  allowBackorder: false,
};

const toForm = (p: Product): Form => {
  const mediaByUrl = new Map((p.media ?? []).map(m => [m.url, m]));
  const media: MediaItemValue[] = p.images.map(url => {
    const meta = mediaByUrl.get(url);
    return { url, alt: meta?.alt ?? '', ...(meta?.mediaId ? { mediaId: meta.mediaId } : {}) };
  });
  return {
    name: p.name,
    sku: p.sku,
    brandName: p.brandName,
    brandId: p.brandId,
    series: p.series ?? '',
    categoryId: p.categoryId,
    subcategoryId: p.subcategoryId ?? '',
    price: (p.priceMinor / 100).toFixed(2),
    compare: p.originalPriceMinor === null ? '' : (p.originalPriceMinor / 100).toFixed(2),
    description: p.description,
    shortDescription: p.shortDescription,
    media,
    attributes: p.attributes.map(a => ({ name: a.name, value: a.value, group: a.group ?? '' })),
    warrantyMonths: String(p.warrantyMonths ?? 0),
    isFeatured: Boolean(p.isFeatured),
    allowBackorder: Boolean(p.allowBackorder),
  };
};

const money = (value: string) => {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('Enter a valid price with at most two decimal places.');
  }
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
};

const message = (e: unknown) => (e instanceof Error ? e.message : 'The request failed.');
const endpoint = (slug: string) => `/api/admin/products/${encodeURIComponent(slug)}` as const;
const publicationState = (product: Product) =>
  product.archived ? 'Archived' : product.published ? 'Published' : 'Draft';

type Setup = {
  payload: Record<string, unknown> & { slug: string };
  stock: { adjustmentId: string; delta: number; reason: 'delivery' } | null;
  publish: boolean;
  created: boolean;
};

type SectionKey = 'basic' | 'media' | 'pricing' | 'specs' | 'inventory' | 'publishing';

function CollapsibleSection({
  id,
  step,
  title,
  subtitle,
  open,
  onToggle,
  badge,
  children,
}: {
  id: SectionKey;
  step: number;
  title: string;
  subtitle: string;
  open: boolean;
  onToggle(id: SectionKey): void;
  badge?: string;
  children: React.ReactNode;
}) {

  return (
    <div className="au-panel" style={{ padding: '0', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => onToggle(id)}
        aria-expanded={open}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '14px 18px',
          background: open ? 'var(--au-soft)' : 'transparent',
          borderBottom: open ? '1px solid var(--au-line)' : 'none',
          textAlign: 'left',
          cursor: 'pointer',
        }}
      >
        <div className="au-actions" style={{ gap: '10px' }}>
          <span
            className="au-pill tone-info au-num"
            style={{ minWidth: '24px', justifyContent: 'center' }}
          >
            {step}
          </span>
          <div>
            <strong style={{ display: 'block', fontSize: 'var(--text-sm)' }}>{title}</strong>
            <small className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
              {subtitle}
            </small>
          </div>
        </div>
        <div className="au-actions">
          {badge && <StatusBadge tone="neutral">{badge}</StatusBadge>}
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </div>
      </button>
      {open && <div style={{ padding: '18px' }}>{children}</div>}
    </div>
  );
}

function Editor({
  product,
  categories,
  onClose,
  onSaved,
  onChanged,
}: {
  product: Product | null;
  categories: Category[];
  onClose: () => void;
  onSaved: (message: string) => void;
  onChanged: () => void;
}) {
  const initial = useMemo(() => (product ? toForm(product) : blank), [product]);
  const [form, setForm] = useState<Form>(initial);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [initialStock, setInitialStock] = useState('0');
  const [publishNow, setPublishNow] = useState(false);
  const [setup, setSetup] = useState<Setup>();
  const [snapshot, setSnapshot] = useState<Product>();
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    basic: true,
    media: true,
    pricing: true,
    specs: Boolean(product?.attributes.length),
    inventory: !product,
    publishing: true,
  });

  // Brand selector state + inline brand creation
  const { data: brandData, reload: reloadBrands } = useLoad<{ brands: Brand[] }>('/api/admin/brands');
  const [brandSearch, setBrandSearch] = useState('');
  const [brandDropdownOpen, setBrandDropdownOpen] = useState(false);
  const [inlineBrandOpen, setInlineBrandOpen] = useState(false);
  const [createdBrands, setCreatedBrands] = useState<Brand[]>([]);

  const lock = useRef(false);

  const allBrands = useMemo(() => {
    const merged = new Map<string, Brand>();
    for (const b of brandData?.brands ?? []) merged.set(b.id, b);
    for (const b of createdBrands) merged.set(b.id, b);
    return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [brandData, createdBrands]);

  const filteredBrands = useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    if (!q) return allBrands;
    return allBrands.filter(b => b.name.toLowerCase().includes(q) || b.id.toLowerCase().includes(q));
  }, [allBrands, brandSearch]);

  const selectedBrand = allBrands.find(b => b.id === form.brandId);
  const selectedCategory = categories.find(c => c.id === form.categoryId);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(current => ({ ...current, [key]: value }));
    setFieldErrors(prev => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || (!product && (initialStock !== '0' || publishNow));

  function toggleSection(id: SectionKey) {
    setOpenSections(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function close() {
    if (busy) return;
    if (setup && !window.confirm('Leave product setup? Check this product and its stock history before making any further adjustments.')) {
      return;
    }
    if (!setup && dirty && !window.confirm('Discard your unsaved changes?')) return;
    onClose();
  }

  async function completeSetup(start: Setup, first = false) {
    let current = start;
    const path = endpoint(current.payload.slug);
    let step = 'checking the product';
    try {
      let saved: Product | undefined;
      if (!first) {
        try {
          saved = (await api<{ product: Product }>(path, 'GET', undefined, AbortSignal.timeout(20000))).product;
        } catch (e) {
          if (current.created || !(e instanceof ApiError) || e.status !== 404) throw e;
        }
      }
      if (!saved) {
        step = 'creating the draft';
        await api('/api/admin/products', 'POST', current.payload, AbortSignal.timeout(20000));
        current = { ...current, created: true };
        setSetup(current);
        onChanged();
        step = 'checking the created draft';
        saved = (await api<{ product: Product }>(path, 'GET', undefined, AbortSignal.timeout(20000))).product;
      } else if (!current.created) {
        current = { ...current, created: true };
        setSetup(current);
        onChanged();
      }
      setSnapshot(saved);
      if (saved.archived) {
        setError('This product is archived. Restore it from Archive before continuing setup.');
        return;
      }
      if (current.stock) {
        step = 'initializing stock';
        await api(`${path}/stock`, 'POST', current.stock, AbortSignal.timeout(20000));
        current = { ...current, stock: null };
        setSetup(current);
        onChanged();
        step = 'checking stock after the adjustment';
        saved = (await api<{ product: Product }>(path, 'GET', undefined, AbortSignal.timeout(20000))).product;
        setSnapshot(saved);
      }
      if (current.publish && !saved.published) {
        step = 'publishing the product';
        await api(`${path}/publication`, 'PATCH', { published: true }, AbortSignal.timeout(20000));
      }
      onSaved(current.publish || saved.published ? 'Product created and published.' : 'Product created as a draft.');
    } catch (e) {
      setError(`Setup stopped while ${step}. ${message(e)}`);
      try {
        const { product: fetched } = await api<{ product: Product }>(path, 'GET', undefined, AbortSignal.timeout(20000));
        setSnapshot(fetched);
        if (!current.created) setSetup({ ...current, created: true });
        onChanged();
      } catch (lookupError) {
        setSnapshot(undefined);
        if (
          !current.created &&
          step === 'creating the draft' &&
          e instanceof ApiError &&
          [400, 409].includes(e.status) &&
          lookupError instanceof ApiError &&
          lookupError.status === 404
        ) {
          setSetup(undefined);
        } else {
          setError(previous => `${previous} The current product state could not be loaded. ${message(lookupError)}`);
        }
      }
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Product name is required.';
    if (!form.sku.trim()) errs.sku = 'SKU is required.';
    if (!form.brandId.trim() || !form.brandName.trim()) errs.brandId = 'Select or create a brand.';
    if (!form.categoryId) errs.categoryId = 'Select a category.';
    if (!form.price.trim()) errs.price = 'Selling price is required.';

    if (Object.keys(errs).length) {
      setFieldErrors(errs);
      setError('Please complete all required fields.');
      setOpenSections(prev => ({ ...prev, basic: true, pricing: true }));
      return;
    }

    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const priceMinor = money(form.price);
      const originalPriceMinor = form.compare.trim() ? money(form.compare) : null;
      if (originalPriceMinor !== null && originalPriceMinor < priceMinor) {
        throw new Error('Compare-at price must be greater than or equal to the selling price.');
      }
      const warrantyNum = Number(form.warrantyMonths || '0');
      if (!Number.isInteger(warrantyNum) || warrantyNum < 0 || warrantyNum > 240) {
        throw new Error('Warranty must be between 0 and 240 months.');
      }

      const cleanMedia = form.media.map(m => ({
        url: m.url,
        alt: m.alt.trim(),
        ...(m.mediaId ? { mediaId: m.mediaId } : {}),
      }));
      const images = cleanMedia.map(m => m.url);

      const attributes: Attribute[] = [];
      for (const row of form.attributes) {
        const n = row.name.trim();
        const v = row.value.trim();
        const g = row.group.trim();
        if (!n && !v) continue;
        if (!n || !v) {
          throw new Error('Each specification row must include both a name and a value.');
        }
        attributes.push({ name: n, value: v, ...(g ? { group: g } : {}) });
      }

      const values = {
        name: form.name.trim(),
        sku: form.sku.trim(),
        brandName: form.brandName.trim(),
        brandId: form.brandId.trim(),
        series: form.series.trim() || null,
        categoryId: form.categoryId,
        subcategoryId: form.subcategoryId || null,
        priceMinor,
        originalPriceMinor,
        description: form.description,
        shortDescription: form.shortDescription,
        images,
        media: cleanMedia,
        attributes,
        warrantyMonths: warrantyNum,
        isFeatured: form.isFeatured,
        allowBackorder: form.allowBackorder,
      };

      if (product) {
        const patch: Record<string, unknown> = {};
        if (values.name !== product.name) patch.name = values.name;
        if (values.sku !== product.sku) patch.sku = values.sku;
        if (values.brandId !== product.brandId) patch.brandId = values.brandId;
        if (values.brandName !== product.brandName) patch.brandName = values.brandName;
        if (values.series !== (product.series ?? null)) patch.series = values.series;
        if (values.categoryId !== product.categoryId) patch.categoryId = values.categoryId;
        if (values.subcategoryId !== (product.subcategoryId ?? null)) patch.subcategoryId = values.subcategoryId;
        if (values.priceMinor !== product.priceMinor) patch.priceMinor = values.priceMinor;
        if (values.originalPriceMinor !== product.originalPriceMinor) patch.originalPriceMinor = values.originalPriceMinor;
        if (values.description !== product.description) patch.description = values.description;
        if (values.shortDescription !== product.shortDescription) patch.shortDescription = values.shortDescription;
        if (JSON.stringify(values.images) !== JSON.stringify(product.images)) patch.images = values.images;
        if (JSON.stringify(values.media) !== JSON.stringify(product.media ?? [])) patch.media = values.media;
        if (JSON.stringify(values.attributes) !== JSON.stringify(product.attributes)) patch.attributes = values.attributes;
        if (values.warrantyMonths !== (product.warrantyMonths ?? 0)) patch.warrantyMonths = values.warrantyMonths;
        if (values.isFeatured !== Boolean(product.isFeatured)) patch.isFeatured = values.isFeatured;
        if (values.allowBackorder !== Boolean(product.allowBackorder)) patch.allowBackorder = values.allowBackorder;

        if (!Object.keys(patch).length) {
          onClose();
          return;
        }
        await api(endpoint(product.slug), 'PATCH', { ...patch, expectedUpdatedAt: product.updatedAt });
        onSaved('Product updated.');
      } else {
        if (!/^\d+$/.test(initialStock) || Number(initialStock) > 1000000) {
          throw new Error('Initial stock must be a whole number from 0 to 1,000,000.');
        }
        const base =
          form.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 70)
            .replace(/^-|-$/g, '') || 'product';
        const slug = `${base}-${crypto.randomUUID().slice(0, 8)}`;
        const planned: Setup = {
          payload: { slug, ...values },
          created: false,
          publish: publishNow,
          stock:
            Number(initialStock) > 0
              ? { adjustmentId: crypto.randomUUID(), delta: Number(initialStock), reason: 'delivery' }
              : null,
        };
        setSetup(planned);
        await completeSetup(planned, true);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function resume() {
    if (!setup || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await completeSetup(setup);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const discountPreview = useMemo(() => {
    try {
      if (!form.price.trim() || !form.compare.trim()) return null;
      const p = money(form.price);
      const c = money(form.compare);
      if (c <= p || c === 0) return null;
      return Math.round(((c - p) * 100) / c);
    } catch {
      return null;
    }
  }, [form.price, form.compare]);

  if (setup) {

  return (
      <AdminModal title="Product setup" onClose={close}>
        <div className="au-stack">
          <p role="status">
            {setup.created ? 'Product created.' : 'Checking product creation.'} Product ID: {setup.payload.slug}
          </p>
          {snapshot && (
            <p className="au-muted">
              {publicationState(snapshot)} · {snapshot.stock} available · {snapshot.reserved} reserved
            </p>
          )}
          {setup.stock && (
            <p>
              Initial stock is unconfirmed. Continuing uses the same adjustment ID, even if the previous request reached
              the server.
            </p>
          )}
          {Number(initialStock) > 0 && !setup.stock && <p>Initial stock adjustment recorded.</p>}
          {setup.publish && !snapshot?.published && <p>Publication is unconfirmed.</p>}
          {error && (
            <p role="alert" className="au-error">
              {error}
            </p>
          )}
          <div className="au-actions">
            <AdminButton variant="primary" disabled={busy || snapshot?.archived} onClick={() => void resume()}>
              {busy ? 'Setting up…' : 'Continue setup'}
            </AdminButton>
            <AdminButton disabled={busy} onClick={close}>
              Close setup
            </AdminButton>
          </div>
        </div>
      </AdminModal>
    );
  }


  return (
    <AdminModal title={product ? `Edit product: ${product.name}` : 'Add product'} onClose={close} wide>
      <form onSubmit={save} className="au-stack" style={{ gap: '14px' }}>
        {/* 1. Basic information */}
        <CollapsibleSection
          id="basic"
          step={1}
          title="Basic information"
          subtitle="Core identity, brand association, category placement, and descriptions"
          open={openSections.basic}
          onToggle={toggleSection}
          badge={form.name ? 'Filled' : 'Required'}
        >
          <div className="au-stack" style={{ gap: '14px' }}>
            <div className="au-grid-2" style={{ gap: '14px' }}>
              <Field label="Product name *" error={fieldErrors.name}>
                <input required maxLength={180} value={form.name} onChange={e => set('name', e.target.value)} />
              </Field>
              <Field label="SKU *" error={fieldErrors.sku}>
                <input required maxLength={80} value={form.sku} onChange={e => set('sku', e.target.value)} />
              </Field>
            </div>

            {/* Searchable Brand Selector + Inline Creation */}
            <div className="au-field">
              <span>Brand *</span>
              <div className="au-toolbar" style={{ gap: '8px' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
                  <div className="au-search" style={{ width: '100%' }}>
                    <Search size={15} />
                    <input
                      aria-label="Search or select brand"
                      placeholder={form.brandName ? `${form.brandName} (${form.brandId})` : 'Search existing brands…'}
                      value={brandSearch}
                      onFocus={() => setBrandDropdownOpen(true)}
                      onChange={e => {
                        setBrandSearch(e.target.value);
                        setBrandDropdownOpen(true);
                      }}
                    />
                    {form.brandId && (
                      <StatusBadge tone="info">{form.brandName}</StatusBadge>
                    )}
                  </div>
                  {brandDropdownOpen && (
                    <div
                      className="au-panel"
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 4px)',
                        left: 0,
                        right: 0,
                        zIndex: 30,
                        padding: '6px',
                        maxHeight: '220px',
                        overflowY: 'auto',
                        boxShadow: 'var(--au-shadow-md)',
                      }}
                    >
                      {filteredBrands.map(b => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setForm(prev => ({ ...prev, brandId: b.id, brandName: b.name, series: '' }));
                            setBrandSearch('');
                            setBrandDropdownOpen(false);
                          }}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 10px',
                            borderRadius: 'var(--radius-sm)',
                            background: form.brandId === b.id ? 'var(--au-soft)' : 'transparent',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <span>
                            <strong>{b.name}</strong> <small className="au-muted">({b.id})</small>
                          </span>
                          {b.logoUrl && (
                            <img src={b.logoUrl} alt="" style={{ width: '20px', height: '20px', objectFit: 'contain' }} />
                          )}
                        </button>
                      ))}
                      {filteredBrands.length === 0 && (
                        <p className="au-muted" style={{ padding: '8px 10px', fontSize: 'var(--text-xs)' }}>
                          No matching brands found.
                        </p>
                      )}
                      <div style={{ borderTop: '1px solid var(--au-line)', marginTop: '4px', paddingTop: '6px' }}>
                        <AdminButton
                          size="sm"
                          variant="primary"
                          style={{ width: '100%' }}
                          onClick={() => {
                            setBrandDropdownOpen(false);
                            setInlineBrandOpen(true);
                          }}
                        >
                          <Plus size={14} /> Create new brand
                        </AdminButton>
                      </div>
                    </div>
                  )}
                </div>
                <AdminButton
                  size="sm"
                  onClick={() => {
                    setBrandDropdownOpen(false);
                    setInlineBrandOpen(true);
                  }}
                >
                  <Plus size={14} /> Create new brand
                </AdminButton>
              </div>
              {fieldErrors.brandId && (
                <small role="alert" className="au-error">
                  {fieldErrors.brandId}
                </small>
              )}
              {form.brandId && !selectedBrand && (
                <small className="au-muted">
                  Using existing brand identifier <code>{form.brandId}</code> ({form.brandName}).
                </small>
              )}
            </div>

            <div className="au-grid-3" style={{ gap: '14px' }}>
              <Field label="Category *" error={fieldErrors.categoryId}>
                <select
                  required
                  value={form.categoryId}
                  onChange={e => setForm(current => ({ ...current, categoryId: e.target.value, subcategoryId: '' }))}
                >
                  <option value="">Choose category</option>
                  {categories.map(c => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Subcategory">
                <select value={form.subcategoryId} onChange={e => set('subcategoryId', e.target.value)}>
                  <option value="">None</option>
                  {selectedCategory?.subcategories.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Series (optional)">
                {selectedBrand && selectedBrand.seriesList.length > 0 ? (
                  <select value={form.series} onChange={e => set('series', e.target.value)}>
                    <option value="">None</option>
                    {selectedBrand.seriesList.map(s => (
                      <option key={s.id} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    maxLength={180}
                    placeholder="e.g. ROG Strix"
                    value={form.series}
                    onChange={e => set('series', e.target.value)}
                  />
                )}
              </Field>
            </div>

            <Field label="Short description">
              <textarea
                rows={2}
                maxLength={2000}
                placeholder="Concise summary shown near the top of the product page"
                value={form.shortDescription}
                onChange={e => set('shortDescription', e.target.value)}
              />
            </Field>
            <Field label="Full description">
              <textarea
                rows={4}
                maxLength={4000}
                placeholder="Detailed hardware overview and key highlights"
                value={form.description}
                onChange={e => set('description', e.target.value)}
              />
            </Field>
          </div>
        </CollapsibleSection>

        {/* 2. Media */}
        <CollapsibleSection
          id="media"
          step={2}
          title="Media"
          subtitle="Upload multiple images, drag to reorder, choose primary image, or pick from the media library"
          open={openSections.media}
          onToggle={toggleSection}
          badge={`${form.media.length}/12`}
        >
          <ProductMediaUploader items={form.media} onChange={next => set('media', next)} />
        </CollapsibleSection>

        {/* 3. Pricing */}
        <CollapsibleSection
          id="pricing"
          step={3}
          title="Pricing"
          subtitle="Selling price, optional compare-at price, and live discount preview"
          open={openSections.pricing}
          onToggle={toggleSection}
          badge={discountPreview ? `${discountPreview}% off` : undefined}
        >
          <div className="au-grid-2" style={{ gap: '14px' }}>
            <Field label="Selling price (₹) *" error={fieldErrors.price}>
              <input required inputMode="decimal" value={form.price} onChange={e => set('price', e.target.value)} />
            </Field>
            <Field label="Compare-at price (₹)" help="Optional original MRP to display savings.">
              <input inputMode="decimal" value={form.compare} onChange={e => set('compare', e.target.value)} />
            </Field>
          </div>
        </CollapsibleSection>

        {/* 4. Specifications */}
        <CollapsibleSection
          id="specs"
          step={4}
          title="Specifications"
          subtitle="Category-appropriate technical attributes displayed on the product page"
          open={openSections.specs}
          onToggle={toggleSection}
          badge={`${form.attributes.length} specs`}
        >
          <div className="au-stack" style={{ gap: '12px' }}>
            {selectedCategory?.featuredTechSpecs && selectedCategory.featuredTechSpecs.length > 0 && (
              <div>
                <small className="au-muted block" style={{ marginBottom: '6px' }}>
                  Suggested specs for {selectedCategory.name}:
                </small>
                <div className="au-actions">
                  {selectedCategory.featuredTechSpecs.map(spec => {
                    const exists = form.attributes.some(a => a.name.toLowerCase() === spec.toLowerCase());

  return (
                      <AdminButton
                        key={spec}
                        size="sm"
                        disabled={exists}
                        onClick={() => set('attributes', [...form.attributes, { name: spec, value: '', group: '' }])}
                      >
                        <Plus size={12} /> {spec}
                      </AdminButton>
                    );
                  })}
                </div>
              </div>
            )}

            {form.attributes.map((row, idx) => (
              <div key={idx} className="au-toolbar" style={{ alignItems: 'flex-end', gap: '8px' }}>
                <Field label={idx === 0 ? 'Specification' : ''}>
                  <input
                    placeholder="e.g. Boost Clock"
                    value={row.name}
                    onChange={e =>
                      set(
                        'attributes',
                        form.attributes.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                      )
                    }
                  />
                </Field>
                <Field label={idx === 0 ? 'Value' : ''}>
                  <input
                    placeholder="e.g. 2.52 GHz"
                    value={row.value}
                    onChange={e =>
                      set(
                        'attributes',
                        form.attributes.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r))
                      )
                    }
                  />
                </Field>
                <Field label={idx === 0 ? 'Group (optional)' : ''}>
                  <input
                    placeholder="e.g. Performance"
                    value={row.group}
                    onChange={e =>
                      set(
                        'attributes',
                        form.attributes.map((r, i) => (i === idx ? { ...r, group: e.target.value } : r))
                      )
                    }
                  />
                </Field>
                <AdminButton
                  size="sm"
                  variant="danger"
                  aria-label="Remove specification"
                  onClick={() =>
                    set(
                      'attributes',
                      form.attributes.filter((_, i) => i !== idx)
                    )
                  }
                >
                  <Trash2 size={14} />
                </AdminButton>
              </div>
            ))}

            <div>
              <AdminButton
                size="sm"
                onClick={() => set('attributes', [...form.attributes, { name: '', value: '', group: '' }])}
              >
                <Plus size={14} /> Add specification
              </AdminButton>
            </div>
          </div>
        </CollapsibleSection>

        {/* 5. Inventory & Warranty */}
        <CollapsibleSection
          id="inventory"
          step={5}
          title="Inventory & warranty"
          subtitle="Initial stock level, backorder rules, and manufacturer warranty"
          open={openSections.inventory}
          onToggle={toggleSection}
          badge={product ? `${product.stock} avail` : `Init ${initialStock}`}
        >
          <div className="au-grid-2" style={{ gap: '14px' }}>
            {!product ? (
              <Field label="Initial stock" help="Recorded via an idempotent delivery adjustment after draft creation.">
                <input
                  inputMode="numeric"
                  value={initialStock}
                  onChange={e => setInitialStock(e.target.value)}
                />
              </Field>
            ) : (
              <div className="au-preview" style={{ padding: '12px' }}>
                <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                  Current stock (manage adjustments in Inventory)
                </span>
                <div className="au-num" style={{ fontWeight: 700, marginTop: '4px' }}>
                  {product.stock} available · {product.reserved} reserved
                </div>
              </div>
            )}
            <Field label="Warranty (months)">
              <input
                inputMode="numeric"
                value={form.warrantyMonths}
                onChange={e => set('warrantyMonths', e.target.value)}
              />
            </Field>
          </div>
          <label className="au-actions" style={{ marginTop: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={form.allowBackorder}
              onChange={e => set('allowBackorder', e.target.checked)}
            />
            <span>Allow backorders when available stock reaches zero</span>
          </label>
        </CollapsibleSection>

        {/* 6. Publishing & Summary */}
        <CollapsibleSection
          id="publishing"
          step={6}
          title="Publishing & summary"
          subtitle="Review product summary and visibility options before saving"
          open={openSections.publishing}
          onToggle={toggleSection}
          badge={product ? publicationState(product) : publishNow ? 'Publish' : 'Draft'}
        >
          <div className="au-stack" style={{ gap: '12px' }}>
            <div className="au-preview" style={{ padding: '14px' }}>
              <div className="au-product">
                {form.media[0]?.url && <img src={form.media[0].url} alt="" />}
                <div>
                  <strong>{form.name || 'Untitled product'}</strong>
                  <small>
                    {form.sku || 'No SKU'} · {form.brandName || 'No brand selected'} · {form.media.length} image(s) ·{' '}
                    {form.attributes.filter(a => a.name.trim()).length} spec(s)
                  </small>
                </div>
              </div>
            </div>

            <label className="au-actions" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={e => set('isFeatured', e.target.checked)}
              />
              <span>
                <Sparkles size={14} style={{ display: 'inline', marginRight: '4px' }} />
                Feature this product on the storefront
              </span>
            </label>

            {!product && (
              <label className="au-actions" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={publishNow} onChange={e => setPublishNow(e.target.checked)} />
                <span>Publish immediately after creation (otherwise saved as draft)</span>
              </label>
            )}
          </div>
        </CollapsibleSection>

        {error && (
          <p role="alert" className="au-error">
            {error}
          </p>
        )}

        <div className="au-savebar">
          <span role="status">{dirty ? 'Unsaved changes' : 'Ready'}</span>
          <div>
            <AdminButton disabled={busy} onClick={close}>
              Cancel
            </AdminButton>
            <button type="submit" className="au-button primary" disabled={busy || !dirty}>
              {busy
                ? 'Saving…'
                : product
                  ? 'Save changes'
                  : publishNow
                    ? 'Create & publish'
                    : 'Save as draft'}
            </button>
          </div>
        </div>
      </form>

      {inlineBrandOpen && (
        <BrandEditorModal
          brand={null}
          onClose={() => setInlineBrandOpen(false)}
          onSaved={newBrand => {
            setCreatedBrands(prev => [...prev, newBrand]);
            setForm(prev => ({
              ...prev,
              brandId: newBrand.id,
              brandName: newBrand.name,
              series: '',
            }));
            setFieldErrors(prev => {
              const next = { ...prev };
              delete next.brandId;
              return next;
            });
            setInlineBrandOpen(false);
            reloadBrands();
          }}
        />
      )}
    </AdminModal>
  );
}

export function AdminProductsPage() {
  const [routeParams, setRouteParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [publication, setPublication] = useState('');
  const [stock, setStock] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Product | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (routeParams.get('action') === 'add') {
      setEditor(null);
      const next = new URLSearchParams(routeParams);
      next.delete('action');
      setRouteParams(next, { replace: true });
    }
  }, [routeParams, setRouteParams]);

  const { data: taxonomy, error: categoryError, reload: reloadCategories } =
    useLoad<{ categories: Category[] }>('/api/categories');

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);

  return () => clearTimeout(timer);
  }, [search]);

  const params = new URLSearchParams({ page: String(page), limit: '20', sort });
  if (query) params.set('q', query);
  if (category) params.set('category', category);
  if (subcategory) params.set('subcategory', subcategory);
  if (publication) params.set('publication', publication);
  if (stock) params.set('stock', stock);

  const { data, error: loadError, reload } = useLoad<{ products: Product[]; total: number }>(
    `/api/admin/products?${params}`
  );
  const categories = taxonomy?.categories ?? [];

  async function edit(product: Product) {
    setError('');
    setBusy(true);
    try {
      const result = await api<{ product: Product }>(endpoint(product.slug));
      setEditor(result.product);
    } catch (e) {
      setError(message(e));
      reload();
    } finally {
      setBusy(false);
    }
  }

  async function action(product: Product, archive = false) {
    if (busy || (archive && !window.confirm(`Archive ${product.name}?`))) return;
    setBusy(true);
    setError('');
    try {
      await api(
        archive ? endpoint(product.slug) : `${endpoint(product.slug)}/publication`,
        archive ? 'DELETE' : 'PATCH',
        archive ? {} : { published: !product.published }
      );
      setNotice(archive ? 'Product archived.' : product.published ? 'Product unpublished.' : 'Product published.');
      reload();
    } catch (e) {
      setError(message(e));
      reload();
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`${endpoint(deleting.slug)}/permanent`, 'DELETE', {});
      setNotice(`Product "${deleting.name}" permanently deleted.`);
      setDeleting(null);
      reload();
    } catch (e) {
      setError(message(e));
      setDeleting(null);
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="au-stack">
      <PageHeading
        title="All products"
        description="Manage products, multi-image galleries, pricing, publication status, and specifications."
        action={
          <AdminButton variant="primary" disabled={!taxonomy} onClick={() => setEditor(null)}>
            <Plus size={15} /> Add product
          </AdminButton>
        }
      />

      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input
            aria-label="Search products"
            placeholder="Search products or SKU…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Category"
          value={category}
          onChange={e => {
            setCategory(e.target.value);
            setSubcategory('');
            setPage(1);
          }}
        >
          <option value="">All categories</option>
          {categories.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Subcategory"
          value={subcategory}
          onChange={e => {
            setSubcategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All subcategories</option>
          {categories
            .find(c => c.id === category)
            ?.subcategories.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>
        <select
          aria-label="Publication"
          value={publication}
          onChange={e => {
            setPublication(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All publication states</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        <select
          aria-label="Stock"
          value={stock}
          onChange={e => {
            setStock(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All stock</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
        <select
          aria-label="Sort"
          value={sort}
          onChange={e => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="newest">Newest</option>
          <option value="price-asc">Price low to high</option>
          <option value="price-desc">Price high to low</option>
          <option value="featured">Featured</option>
        </select>
      </div>

      {categoryError && (
        <Panel>
          <p role="alert" className="au-error">
            {categoryError}{' '}
            <AdminButton size="sm" onClick={reloadCategories}>
              Retry categories
            </AdminButton>
          </p>
        </Panel>
      )}
      {(loadError || error) && (
        <Panel>
          <p role="alert" className="au-error">
            {loadError || error}{' '}
            <AdminButton
              size="sm"
              onClick={() => {
                setError('');
                reload();
              }}
            >
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}
      {notice && (
        <Panel>
          <p role="status">{notice}</p>
        </Panel>
      )}

      {!data && !loadError ? (
        <LoadingSkeleton rows={5} label="Loading products" />
      ) : data && !data.products.length ? (
        <EmptyState
          icon={<Package size={20} />}
          title="No products match these filters"
          description="Adjust your search query or filters, or add a new product."
        />
      ) : (
        data && (
          <>
            <div className="au-table-wrap">
              <table className="au-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.map(p => (
                    <tr key={p.id}>
                      <td data-label="Product">
                        <div className="au-product">
                          {p.images[0] && (
                            <img
                              src={p.images[0]}
                              alt={p.media?.[0]?.alt || ''}
                              onError={e => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          )}
                          <div>
                            <strong>{p.name}</strong>
                            <small>
                              {p.sku} · {p.brandName}
                              {p.images.length > 1 ? ` · ${p.images.length} images` : ''}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category">
                        {p.categoryName}
                        {p.subcategoryName && <> / {p.subcategoryName}</>}
                      </td>
                      <td data-label="Price" className="au-num">
                        ₹{(p.priceMinor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td data-label="Stock" className="au-num">
                        {p.stock} available
                        <small className="block au-muted">{p.reserved} reserved</small>
                      </td>
                      <td data-label="Status">
                        <StatusBadge tone={p.archived ? 'neutral' : p.published ? 'success' : 'warning'} dot>
                          {p.archived ? 'Archived' : p.published ? 'Published' : 'Draft'}
                        </StatusBadge>
                      </td>
                      <td data-label="Created" className="au-muted">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </td>
                      <td data-label="Actions">
                        <div className="au-actions">
                          {!p.archived && (
                            <>
                              <AdminButton size="sm" disabled={busy} onClick={() => void edit(p)}>
                                Edit
                              </AdminButton>
                              <AdminButton size="sm" disabled={busy} onClick={() => void action(p)}>
                                {p.published ? 'Unpublish' : 'Publish'}
                              </AdminButton>
                              <AdminButton
                                size="sm"
                                disabled={busy}
                                onClick={() => void action(p, true)}
                              >
                                Archive
                              </AdminButton>
                              <AdminButton
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() => setDeleting(p)}
                              >
                                <Trash2 size={13} /> Delete
                              </AdminButton>
                            </>
                          )}
                          {p.archived && (
                            <AdminButton
                              size="sm"
                              variant="danger"
                              disabled={busy}
                              onClick={() => setDeleting(p)}
                            >
                              <Trash2 size={13} /> Delete
                            </AdminButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar total={data.total} page={page} pageSize={20} label="products" onPageChange={setPage} />
          </>
        )
      )}

      {editor !== undefined && (
        <Editor
          product={editor}
          categories={categories}
          onClose={() => setEditor(undefined)}
          onChanged={reload}
          onSaved={text => {
            setEditor(undefined);
            setNotice(text);
            reload();
          }}
        />
      )}

      {deleting && (
        <AdminModal title={`Delete "${deleting.name}"?`} onClose={() => !busy && setDeleting(null)}>
          <div className="au-stack">
            <p>
              This will permanently delete <strong>{deleting.name}</strong> ({deleting.sku}). Products referenced by
              existing customer orders or with reserved stock cannot be deleted and must be archived instead.
            </p>
            <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
              <AdminButton disabled={busy} onClick={() => setDeleting(null)}>
                Cancel
              </AdminButton>
              <AdminButton variant="danger" disabled={busy} onClick={() => void confirmDelete()}>
                {busy ? 'Deleting…' : 'Delete permanently'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
