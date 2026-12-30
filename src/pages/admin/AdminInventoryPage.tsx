import { formatDateTime } from '../../lib/utils';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Boxes, Search } from 'lucide-react';
import { api } from '../../services/api';
import { useLoad } from '../../features/checkout/Orders';
import {
  AdminButton,
  EmptyState,
  Field,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
} from './AdminUi';

type Product = {
  id: string;
  name: string;
  sku: string;
  brandName: string;
  categoryName?: string;
  subcategoryName?: string;
  images: string[];
  stock: number;
  reserved: number;
  archived: boolean;
  inventoryUpdatedAt: string | null;
};

type Category = { id: string; name: string; subcategories: Category[] };

type Movement = {
  id: string;
  action: string;
  sku: string | null;
  delta: number | null;
  reservedDelta: number | null;
  reason: string | null;
  actorId: string;
  actorRole: string | null;
  orderId: string | null;
  at: string;
  previousAvailable: number | null;
  newAvailable: number | null;
  previousReserved: number | null;
  newReserved: number | null;
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'The request failed.');
const stockLabel = (stock: number) => (stock === 0 ? 'Out of stock' : stock < 5 ? 'Low stock' : 'In stock');
const stockTone = (stock: number) => (stock === 0 ? 'danger' : stock < 5 ? 'warning' : 'success');
const productPath = (id: string) => `/api/admin/products/${encodeURIComponent(id)}` as const;

export function AdminInventoryPage() {
  const [routeParams, setRouteParams] = useSearchParams();
  const routeStock = routeParams.get('stock') ?? '';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [stock, setStock] = useState(routeStock);
  const [sort, setSort] = useState('stock-asc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setStock(routeStock);
    setPage(1);
  }, [routeStock]);

  const { data: taxonomy, error: categoryError, reload: retryCategories } =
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
  if (stock) params.set('stock', stock);

  const { data, error, reload } = useLoad<{ products: Product[]; total: number }>(`/api/admin/products?${params}`);
  const categories = taxonomy?.categories ?? [];

  function changeStock(next: string) {
    setStock(next);
    setPage(1);
    const updated = new URLSearchParams(routeParams);
    if (next) updated.set('stock', next);
    else updated.delete('stock');
    setRouteParams(updated, { replace: true });
  }

  return (
    <div className="au-stack">
      <PageHeading
        title={stock === 'low' ? 'Low stock' : 'Inventory'}
        description="Available units exclude units reserved for pending orders. Low stock is 1–4 available units."
      />

      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input
            aria-label="Search inventory"
            placeholder="Product name or SKU…"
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
        <select aria-label="Stock status" value={stock} onChange={e => changeStock(e.target.value)}>
          <option value="">All stock</option>
          <option value="in">In stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
        <select
          aria-label="Sort inventory"
          value={sort}
          onChange={e => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="stock-asc">Lowest available first</option>
          <option value="stock-desc">Highest available first</option>
          <option value="newest">Newest products</option>
        </select>
      </div>

      {categoryError && (
        <Panel>
          <p role="alert" className="au-error">
            {categoryError}{' '}
            <AdminButton size="sm" onClick={retryCategories}>
              Retry categories
            </AdminButton>
          </p>
        </Panel>
      )}
      {error && (
        <Panel>
          <p role="alert" className="au-error">
            {error}{' '}
            <AdminButton size="sm" onClick={reload}>
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}

      {!data && !error ? (
        <LoadingSkeleton rows={5} label="Loading inventory" />
      ) : data && data.products.length === 0 ? (
        <EmptyState
          icon={<Boxes size={20} />}
          title="No matching inventory"
          description="No products match the selected search or stock filters."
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
                    <th>Available</th>
                    <th>Reserved</th>
                    <th>Physical</th>
                    <th>Status</th>
                    <th>Last movement</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.products.map(p => (
                    <tr key={p.id}>
                      <td data-label="Product">
                        <div className="au-product">
                          {p.images?.[0] && (
                            <img
                              src={p.images[0]}
                              alt=""
                              onError={e => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          )}
                          <div>
                            <strong>{p.name}</strong>
                            <small>
                              {p.sku} · {p.brandName}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td data-label="Category">
                        {p.categoryName}
                        {p.subcategoryName && ` / ${p.subcategoryName}`}
                      </td>
                      <td data-label="Available" className="au-num">
                        {p.stock}
                      </td>
                      <td data-label="Reserved" className="au-num">
                        {p.reserved}
                      </td>
                      <td data-label="Physical" className="au-num">
                        {p.stock + p.reserved}
                      </td>
                      <td data-label="Status">
                        <div className="au-actions">
                          <StatusBadge tone={stockTone(p.stock)} dot>
                            {stockLabel(p.stock)}
                          </StatusBadge>
                          {p.archived && <StatusBadge tone="neutral">Archived</StatusBadge>}
                        </div>
                      </td>
                      <td data-label="Last movement" className="au-muted">
                        {p.inventoryUpdatedAt ? formatDateTime(p.inventoryUpdatedAt) : 'Not recorded'}
                      </td>
                      <td data-label="Details">
                        <Link className="au-link" to={`/admin/inventory/${encodeURIComponent(p.id)}`}>
                          Manage stock →
                        </Link>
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
    </div>
  );
}

type Request = { adjustmentId: string; delta: number; reason: string };

export function AdminInventoryDetailPage() {
  const { id = '' } = useParams();
  const path = productPath(id);
  const [page, setPage] = useState(1);
  const [direction, setDirection] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lock = useRef(false);

  const { data, error: loadError, reload } = useLoad<{ product: Product }>(path);
  const { data: history, error: historyError, reload: reloadHistory } = useLoad<{
    events: Movement[];
    total: number;
  }>(`${path}/stock/history?page=${page}&limit=20`);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    let request = pending;
    if (!request) {
      const amount = Number(quantity);
      if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(amount) || amount < 1 || amount > 1000000 || !reason || !direction) {
        setError('Choose an adjustment type and reason, and enter a whole quantity from 1 to 1,000,000.');
        return;
      }
      request = { adjustmentId: crypto.randomUUID(), delta: direction === 'add' ? amount : -amount, reason };
      setPending(request);
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ stock: number }>(`${path}/stock`, 'POST', request);
      setPending(null);
      setQuantity('');
      setReason('');
      setDirection('');
      setNotice(`Adjustment recorded. Available stock is ${result.stock}.`);
      reload();
      reloadHistory();
    } catch (e) {
      setError(errorText(e));
      reload();
      reloadHistory();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const product = data?.product;

  return (
    <div className="au-stack">
      <div>
        <Link className="au-link" to="/admin/inventory">
          ← Back to inventory
        </Link>
      </div>
      <PageHeading
        title={product?.name ?? 'Inventory details'}
        description={product ? `${product.sku} · ${product.brandName}` : undefined}
      />

      {loadError && (
        <Panel>
          <p role="alert" className="au-error">
            {loadError}{' '}
            <AdminButton size="sm" onClick={reload}>
              Retry
            </AdminButton>
          </p>
        </Panel>
      )}
      {!product && !loadError && <LoadingSkeleton rows={3} label="Loading inventory details" />}

      {product && (
        <div className="au-grid-2">
          <Panel title="Stock summary" subtitle="Low stock threshold: fewer than 5 available units">
            <div className="au-stack" style={{ gap: '12px' }}>
              <div className="au-product">
                {product.images?.[0] && (
                  <img
                    src={product.images[0]}
                    alt=""
                    onError={e => {
                      e.currentTarget.hidden = true;
                    }}
                  />
                )}
                <div>
                  <strong>
                    {product.categoryName}
                    {product.subcategoryName && ` / ${product.subcategoryName}`}
                  </strong>
                  <small>
                    Last movement: {product.inventoryUpdatedAt ? formatDateTime(product.inventoryUpdatedAt) : 'Not recorded'}
                  </small>
                </div>
              </div>
              <div className="au-actions">
                <StatusBadge tone={stockTone(product.stock)} dot>
                  {stockLabel(product.stock)}
                </StatusBadge>
                {product.archived && <StatusBadge tone="neutral">Archived</StatusBadge>}
              </div>
              <div className="au-grid-3" style={{ gap: '10px' }}>
                <div className="au-preview" style={{ padding: '12px' }}>
                  <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>Available</span>
                  <div className="au-num" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{product.stock}</div>
                </div>
                <div className="au-preview" style={{ padding: '12px' }}>
                  <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>Reserved</span>
                  <div className="au-num" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{product.reserved}</div>
                </div>
                <div className="au-preview" style={{ padding: '12px' }}>
                  <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>Physical</span>
                  <div className="au-num" style={{ fontSize: '1.25rem', fontWeight: 700 }}>{product.stock + product.reserved}</div>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="Adjust available stock">
            {product.archived ? (
              <p className="au-muted">Archived products cannot be adjusted.</p>
            ) : (
              <form onSubmit={submit} className="au-stack" style={{ gap: '14px' }}>
                <Field label="Adjustment type">
                  <select disabled={!!pending || busy} value={direction} onChange={e => setDirection(e.target.value)}>
                    <option value="">Choose a type</option>
                    <option value="add">Add stock</option>
                    <option value="remove">Remove stock</option>
                  </select>
                </Field>
                <Field label="Quantity">
                  <input disabled={!!pending || busy} inputMode="numeric" value={quantity} onChange={e => setQuantity(e.target.value)} />
                </Field>
                <Field label="Reason">
                  <select disabled={!!pending || busy} value={reason} onChange={e => setReason(e.target.value)}>
                    <option value="">Choose a reason</option>
                    <option value="delivery">Delivery</option>
                    <option value="correction">Inventory correction</option>
                    <option value="damage">Damage</option>
                    <option value="return">Return</option>
                  </select>
                </Field>
                {error && <p role="alert" className="au-error">{error}</p>}
                {notice && <p role="status">{notice}</p>}
                {pending && (
                  <p className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                    Retry uses the same adjustment ID. Check the latest stock and history before discarding this request.
                  </p>
                )}
                <div className="au-actions">
                  <button className="au-button primary" disabled={busy} type="submit">
                    {busy ? 'Saving…' : pending ? 'Retry adjustment' : 'Save adjustment'}
                  </button>
                  {pending && (
                    <AdminButton
                      disabled={busy}
                      onClick={() => {
                        setPending(null);
                        setError('');
                      }}
                    >
                      Discard pending request
                    </AdminButton>
                  )}
                </div>
              </form>
            )}
          </Panel>
        </div>
      )}

      <Panel title="Inventory movement history">
        {historyError && (
          <p role="alert" className="au-error">
            {historyError}{' '}
            <AdminButton size="sm" onClick={reloadHistory}>
              Retry
            </AdminButton>
          </p>
        )}
        {!history && !historyError && <LoadingSkeleton rows={3} label="Loading movement history" />}
        {history?.events.length === 0 && <p className="au-muted">No recorded movements.</p>}
        {history?.events.map(event => (
          <div key={event.id} className="au-activity">
            <div>
              <strong>{event.action}</strong>
              <small>
                Available {event.previousAvailable ?? '—'} → {event.newAvailable ?? '—'} · Reserved{' '}
                {event.previousReserved ?? '—'} → {event.newReserved ?? '—'} · Change {event.delta ?? '—'} available,{' '}
                {event.reservedDelta ?? '—'} reserved ({event.reason ?? 'Reason not recorded'})
                <br />
                Actor {event.actorId} ({event.actorRole ?? 'role not recorded'})
                {event.orderId && (
                  <>
                    {' '}
                    · Order{' '}
                    <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(event.orderId)}`}>
                      {event.orderId}
                    </Link>
                  </>
                )}
              </small>
            </div>
            <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
              {formatDateTime(event.at)}
            </span>
          </div>
        ))}
        {history && (
          <PaginationBar total={history.total} page={page} pageSize={20} label="movements" onPageChange={setPage} />
        )}
      </Panel>
    </div>
  );
}
