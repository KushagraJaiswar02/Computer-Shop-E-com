import React, { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Copy, X, HelpCircle, Search, ChevronLeft, ChevronRight, Inbox } from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export const AdminButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'danger' | 'quiet';
    size?: 'sm' | 'md';
  }
> = ({ variant = 'quiet', size = 'md', className = '', ...props }) => (
  <button type="button" className={`au-button ${variant} ${size === 'sm' ? 'sm' : ''} ${className}`.trim()} {...props} />
);

export const PageHeading: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="au-page-heading">
    <div>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {action && <div className="au-actions">{action}</div>}
  </div>
);

export const Panel: React.FC<{
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, children, className = '' }) => (
  <section className={`au-panel ${className}`.trim()}>
    {(title || action) && (
      <div className="au-panel-head">
        <div>
          {title && <h2>{title}</h2>}
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const StatusBadge: React.FC<{
  children: React.ReactNode;
  tone?: StatusTone;
  dot?: boolean;
  title?: string;
}> = ({ children, tone = 'neutral', dot = false, title }) => (
  <span className={`au-pill tone-${tone}`} title={title}>
    {dot && <span className="au-pill-dot" aria-hidden="true" />}
    {children}
  </span>
);

export const Badge: React.FC<{ children: React.ReactNode; title?: string; tone?: StatusTone }> = ({
  children,
  title,
  tone = 'neutral',
}) => <StatusBadge tone={tone} title={title}>{children}</StatusBadge>;

export const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'accent' | 'warning';
  to?: string;
}> = ({ label, value, hint, icon, tone = 'default', to }) => {
  const content = (
    <>
      <div className="au-kpi-top">
        <span>{label}</span>
        {icon && <span className="au-kpi-icon" aria-hidden="true">{icon}</span>}
      </div>
      <div className="au-kpi-value">{value}</div>
      {hint && <div className="au-kpi-meta">{hint}</div>}
    </>
  );
  const cls = `au-kpi ${tone !== 'default' ? `tone-${tone}` : ''}`.trim();
  return to ? <Link className={cls} to={to}>{content}</Link> : <div className={cls}>{content}</div>;
};

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}> = ({ title, description, action, icon }) => (
  <div className="au-empty">
    <div className="au-empty-icon" aria-hidden="true">{icon ?? <Inbox size={20} />}</div>
    <h2>{title}</h2>
    {description && <p>{description}</p>}
    {action}
  </div>
);

export const LoadingSkeleton: React.FC<{ rows?: number; label?: string }> = ({ rows = 4, label = 'Loading…' }) => (
  <div className="au-panel" role="status" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => (
      <div className="au-skeleton" key={i} />
    ))}
  </div>
);

export const PaginationBar: React.FC<{
  total: number;
  page: number;
  pageSize?: number;
  label?: string;
  onPageChange(page: number): void;
}> = ({ total, page, pageSize = 20, label = 'results', onPageChange }) => {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="au-pagination">
      <span className="au-num">{total} {label} · Page {page} of {pages}</span>
      <div>
        <AdminButton size="sm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft size={15} /> Previous
        </AdminButton>
        <AdminButton size="sm" aria-label="Next page" disabled={page * pageSize >= total} onClick={() => onPageChange(page + 1)}>
          Next <ChevronRight size={15} />
        </AdminButton>
      </div>
    </div>
  );
};

export const AdminModal: React.FC<{
  title: string;
  children: React.ReactNode;
  onClose(): void;
  wide?: boolean;
  drawer?: boolean;
}> = ({ title, children, onClose, wide, drawer }) => {
  const root = useRef<HTMLDivElement>(null);
  const heading = useId();
  useModalFocus(root, onClose);
  return (
    <div
      className={`au-overlay ${drawer ? 'au-drawer-overlay' : ''}`}
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={root}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        className={`au-modal ${wide ? 'wide' : ''} ${drawer ? 'au-help-drawer' : ''}`}
      >
        <div className="au-modal-heading">
          <h2 id={heading}>{title}</h2>
          <AdminButton size="sm" aria-label="Close dialog" onClick={onClose}>
            <X size={16} />
          </AdminButton>
        </div>
        {children}
      </div>
    </div>
  );
};

export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const before = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.('a[href]');
      if (
        link &&
        link.getAttribute('target') !== '_blank' &&
        link.getAttribute('href') !== window.location.pathname + window.location.search &&
        !window.confirm('You have unsaved changes. Leave without saving?')
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [dirty]);
}

export const SaveBar: React.FC<{
  dirty: boolean;
  onSave(): void;
  onDiscard(): void;
  label?: string;
}> = ({ dirty, onSave, onDiscard, label = 'Save changes' }) => (
  <div className="au-savebar" role="region" aria-label="Save changes">
    <span role="status">{dirty ? 'You have unsaved changes' : 'All changes saved'}</span>
    <div>
      <AdminButton disabled={!dirty} onClick={onDiscard}>Discard</AdminButton>
      <AdminButton variant="primary" disabled={!dirty} onClick={onSave}>{label}</AdminButton>
    </div>
  </div>
);

export const FormSection: React.FC<{
  title: string;
  help?: string;
  children: React.ReactNode;
}> = ({ title, help, children }) => (
  <fieldset className="au-form-section">
    <legend>{title}</legend>
    {help && <p className="au-muted">{help}</p>}
    <div className="au-fields">{children}</div>
  </fieldset>
);

export const Field: React.FC<{
  label: string;
  help?: string;
  error?: string;
  children: React.ReactNode;
}> = ({ label, help, error, children }) => {
  const id = useId();
  const control = React.isValidElement<React.AriaAttributes>(children)
    ? React.cloneElement(children, {
        'aria-labelledby': children.props['aria-labelledby'] ?? `${id}-label`,
        'aria-describedby':
          [children.props['aria-describedby'], help && `${id}-help`, error && `${id}-error`]
            .filter(Boolean)
            .join(' ') || undefined,
        'aria-invalid': error ? true : children.props['aria-invalid'],
      })
    : children;
  return (
    <label className="au-field">
      <span id={`${id}-label`}>{label}</span>
      {control}
      {help && <small id={`${id}-help`}>{help}</small>}
      {error && <small id={`${id}-error`} role="alert" className="au-error">{error}</small>}
    </label>
  );
};

interface Toast {
  message: string;
  undo?: () => void;
}
const ToastContext = createContext<(message: string, undo?: () => void) => void>(() => undefined);
export const useAdminToast = () => useContext(ToastContext);

export const AdminToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 10000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext.Provider value={(message, undo) => setToast({ message, undo })}>
      {children}
      {toast && (
        <div className="au-toast" role="status">
          <span>{toast.message}</span>
          {toast.undo && (
            <AdminButton
              size="sm"
              onClick={() => {
                try {
                  toast.undo?.();
                  setToast(null);
                } catch (failure) {
                  setToast({ message: failure instanceof Error ? failure.message : 'Could not undo.' });
                }
              }}
            >
              Undo
            </AdminButton>
          )}
          <AdminButton size="sm" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            <X size={15} />
          </AdminButton>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export interface Column<T> {
  key: string;
  label: string;
  render(row: T): React.ReactNode;
  sortValue?: (row: T) => string | number;
}

export function AdminList<T extends { id: string }>({
  title,
  description,
  rows,
  columns,
  searchText,
  initialSearch = '',
  filters,
  action,
  emptyAction,
  loading = false,
  bulkActions,
  hideHeading = false,
}: {
  hideHeading?: boolean;
  title: string;
  description?: string;
  rows: T[];
  columns: Column<T>[];
  searchText(row: T): string;
  initialSearch?: string;
  filters?: React.ReactNode;
  action?: React.ReactNode;
  emptyAction?: React.ReactNode;
  loading?: boolean;
  bulkActions?: { label: string; run(rows: T[]): void }[];
}) {
  const [query, setQuery] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('');
  const [descending, setDescending] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => { setQuery(initialSearch); }, [initialSearch]);
  useEffect(() => { setPage(1); setSelected([]); }, [query, rows]);

  const found = useMemo(() => {
    const items = rows.filter(row => searchText(row).toLowerCase().includes(query.trim().toLowerCase()));
    const column = columns.find(col => col.key === sort);
    if (column?.sortValue) {
      items.sort((a, b) => {
        const x = column.sortValue!(a);
        const y = column.sortValue!(b);
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * (descending ? -1 : 1);
      });
    }
    return items;
  }, [rows, query, sort, descending, columns, searchText]);

  const pages = Math.max(1, Math.ceil(found.length / 10));
  const safePage = Math.min(page, pages);
  const visible = found.slice((safePage - 1) * 10, safePage * 10);
  const toggle = (id: string) =>
    setSelected(current => (current.includes(id) ? current.filter(value => value !== id) : [...current, id]));

  return (
    <div className="au-stack">
      {!hideHeading ? (
        <PageHeading title={title} description={description} action={action} />
      ) : (
        description && <p className="au-muted">{description}</p>
      )}
      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input
            aria-label={`Search ${title.toLowerCase()}`}
            placeholder={`Search ${title.toLowerCase()}…`}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        {filters}
        <select
          className="au-mobile-sort"
          aria-label="Sort list"
          value={sort ? `${sort}:${descending ? 'desc' : 'asc'}` : ''}
          onChange={event => {
            const [key, direction] = event.target.value.split(':');
            setSort(key);
            setDescending(direction === 'desc');
          }}
        >
          <option value="">Default order</option>
          {columns
            .filter(col => col.sortValue)
            .flatMap(col => [
              <option key={`${col.key}:asc`} value={`${col.key}:asc`}>{col.label} ↑</option>,
              <option key={`${col.key}:desc`} value={`${col.key}:desc`}>{col.label} ↓</option>,
            ])}
        </select>
      </div>
      {!!selected.length && (
        <div className="au-bulk">
          <span>{selected.length} selected</span>
          {bulkActions?.map(item => (
            <AdminButton key={item.label} size="sm" onClick={() => item.run(rows.filter(row => selected.includes(row.id)))}>
              {item.label}
            </AdminButton>
          ))}
          <AdminButton size="sm" onClick={() => setSelected([])}>Clear selection</AdminButton>
        </div>
      )}
      {loading ? (
        <LoadingSkeleton rows={4} label={`Loading ${title.toLowerCase()}`} />
      ) : !found.length ? (
        <EmptyState
          title={query ? 'No matches found' : `No ${title.toLowerCase()} yet`}
          description={query ? 'Try a different search or clear your filters.' : 'Your items will appear here when they are available.'}
          action={
            <div className="au-actions" style={{ justifyContent: 'center' }}>
              {query && <AdminButton onClick={() => setQuery('')}>Clear search</AdminButton>}
              {emptyAction}
            </div>
          }
        />
      ) : (
        <>
          <div className="au-table-wrap">
            <table className="au-table">
              <thead>
                <tr>
                  {bulkActions && (
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select this page"
                        checked={visible.length > 0 && visible.every(row => selected.includes(row.id))}
                        onChange={event =>
                          setSelected(
                            event.target.checked
                              ? Array.from(new Set([...selected, ...visible.map(row => row.id)]))
                              : selected.filter(id => !visible.some(row => row.id === id))
                          )
                        }
                      />
                    </th>
                  )}
                  {columns.map(col => (
                    <th key={col.key} aria-sort={sort === col.key ? (descending ? 'descending' : 'ascending') : undefined}>
                      {col.sortValue ? (
                        <button
                          onClick={() => {
                            setSort(col.key);
                            setDescending(sort === col.key ? !descending : false);
                          }}
                        >
                          {col.label} {sort === col.key ? (descending ? '↓' : '↑') : '↕'}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map(row => (
                  <tr key={row.id}>
                    {bulkActions && (
                      <td data-label="Select">
                        <input
                          type="checkbox"
                          aria-label={`Select ${searchText(row).slice(0, 80)}`}
                          checked={selected.includes(row.id)}
                          onChange={() => toggle(row.id)}
                        />
                      </td>
                    )}
                    {columns.map(col => (
                      <td key={col.key} data-label={col.label}>{col.render(row)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar total={found.length} page={safePage} pageSize={10} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

const tips: Record<string, string[]> = {
  products: ['Search by product name, brand or your stock code (SKU).', 'Use the stock filter to find items that need ordering.', 'Archive removes a product from the shop.', 'New products can be created as drafts or published.'],
  archive: ['Archived products are hidden from the shop.', 'Restore puts a product back with its saved details.', 'Restored products remain unpublished.'],
  orders: ['Search by order number or customer name.', 'Open an order to see the delivery address and every item.', 'Use the status filter to find new orders.'],
  enquiries: ['Search customer names, email addresses or messages.', 'Open enquiries are everything not yet Resolved.', 'Open an enquiry to see the message, the product and the contact details, and to keep a private note.'],
  storefront: ['Choose the part of the homepage you want to change in the sidebar.', 'Drag a section by its six-dot handle to change the homepage order; the arrow buttons work too.', 'Review your edits, then save them to publish to the shop.', 'Banner previews help you check the headline and image.'],
  history: ['Each change records who made it and when.', 'Filter by event type, actor ID, entity ID or date range.', 'History includes events recorded in the shop database.'],
  settings: ['Shop content is edited from the Homepage, Banners and Products pages.'],
  categories: ['Categories group similar products.', 'Subcategories are shown under their parent category.', 'Add, edit or remove categories directly from this view.'],
  brands: ['Each brand has its own product series.', 'Use this directory to check the available brands.', 'Brand and series editing is coming in a future phase.'],
  dashboard: ['Start with the four top KPIs and Products requiring attention.', 'Sales show paid orders by the day they were placed, in India time.', 'Financial totals are based on matched payment and refund records.', 'Press / to search orders from anywhere.'],
};

export const AdminHelp: React.FC = () => {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const part = location.pathname.split('/')[2] || 'dashboard';
  const items = tips[part] || tips.storefront;
  return (
    <>
      <AdminButton size="sm" onClick={() => setOpen(true)} aria-label="How this works">
        <HelpCircle size={15} />
        <span className="hidden md:inline">Guide</span>
      </AdminButton>
      {open && (
        <AdminModal drawer title="How this works" onClose={() => setOpen(false)}>
          <ol className="au-tips">
            {items.map(item => (
              <li key={item}>{item}</li>
            ))}
          </ol>
          <Link className="au-link" to="/">View your store →</Link>
        </AdminModal>
      )}
    </>
  );
};

export function CopyChip({ value, display, title }: { value: string; display?: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard API may be unavailable on insecure origins; fail silently.
    }
  }
  return (
    <button
      type="button"
      className={`au-od-copy${copied ? ' copied' : ''}`}
      onClick={() => void copy()}
      title={title ?? `Copy ${value}`}
      aria-label={`Copy ${value}`}
    >
      <span>{copied ? 'Copied' : (display ?? value)}</span>
      {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
    </button>
  );
}
