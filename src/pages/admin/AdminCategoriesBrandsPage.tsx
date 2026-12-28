import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Search, Tag } from 'lucide-react';
import { api } from '../../services/api';
import { categories as fetchCategories } from '../../services/catalog';
import { useLoad } from '../../features/checkout/Orders';
import type { Brand, Category } from '../../types';
import { BrandEditorModal } from '../../components/admin/BrandEditorModal';
import {
  AdminButton,
  AdminList,
  AdminModal,
  Badge,
  EmptyState,
  Field,
  LoadingSkeleton,
  PageHeading,
  Panel,
  StatusBadge,
} from './AdminUi';

export const AdminCategoriesBrandsPage: React.FC = () => {
  const location = useLocation();
  const brandView = location.pathname.endsWith('/brands');
  return brandView ? <BrandManager /> : <CategoryManager />;
};

function BrandManager() {
  const { data, error, reload } = useLoad<{ brands: Brand[] }>('/api/admin/brands');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'with-products' | 'no-logo'>('all');
  const [editor, setEditor] = useState<Brand | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Brand | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const filtered = useMemo(() => {
    const list = data?.brands ?? [];
    const q = search.trim().toLowerCase();
    return list.filter(b => {
      if (filter === 'with-products' && !(b.productCount && b.productCount > 0)) return false;
      if (filter === 'no-logo' && b.logoUrl) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.seriesList.some(s => s.name.toLowerCase().includes(q))
      );
    });
  }, [data, search, filter]);

  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    setActionError('');
    try {
      await api(`/api/admin/brands/${encodeURIComponent(deleting.slug || deleting.id)}`, 'DELETE', {});
      setNotice(`Brand "${deleting.name}" deleted.`);
      setDeleting(null);
      reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not delete brand.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="au-stack">
      <PageHeading
        title="Brands & series"
        description="Create and manage hardware brands, brand logos, product series, and product associations."
        action={
          <AdminButton variant="primary" onClick={() => setEditor(null)}>
            <Plus size={15} /> Create brand
          </AdminButton>
        }
      />

      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input
            aria-label="Search brands"
            placeholder="Search brands, identifiers, or series…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter brands"
          value={filter}
          onChange={e => setFilter(e.target.value as 'all' | 'with-products' | 'no-logo')}
        >
          <option value="all">All brands</option>
          <option value="with-products">With products</option>
          <option value="no-logo">Missing logo</option>
        </select>
      </div>

      {(error || actionError) && (
        <Panel>
          <p role="alert" className="au-error">
            {error || actionError}{' '}
            {error && (
              <AdminButton size="sm" onClick={reload}>
                Retry
              </AdminButton>
            )}
          </p>
        </Panel>
      )}
      {notice && (
        <Panel>
          <p role="status">{notice}</p>
        </Panel>
      )}

      {!data && !error ? (
        <LoadingSkeleton rows={4} label="Loading brands" />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Tag size={20} />}
          title={search || filter !== 'all' ? 'No brands match your filters' : 'No brands created yet'}
          description="Create your first brand to assign logos, descriptions, and hardware series."
          action={
            <AdminButton variant="primary" onClick={() => setEditor(null)}>
              <Plus size={15} /> Create brand
            </AdminButton>
          }
        />
      ) : (
        <div className="au-table-wrap">
          <table className="au-table">
            <thead>
              <tr>
                <th>Brand</th>
                <th>Description</th>
                <th>Series</th>
                <th>Products</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(b => {
                const initials = b.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map(p => p[0]?.toUpperCase() ?? '')
                  .join('') || 'BR';
                return (
                  <tr key={b.id}>
                    <td data-label="Brand">
                      <div className="au-product">
                        {b.logoUrl ? (
                          <img src={b.logoUrl} alt={`${b.name} logo`} />
                        ) : (
                          <div
                            style={{
                              width: '42px',
                              height: '42px',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--au-line)',
                              background: 'var(--au-soft)',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 700,
                              fontSize: 'var(--text-xs)',
                              color: 'var(--au-muted)',
                              flexShrink: 0,
                            }}
                          >
                            {initials}
                          </div>
                        )}
                        <div>
                          <strong>{b.name}</strong>
                          <small>{b.id}</small>
                        </div>
                      </div>
                    </td>
                    <td data-label="Description">{b.description || <span className="au-muted">No description</span>}</td>
                    <td data-label="Series">
                      <div className="au-actions">
                        {b.seriesList.map(s => (
                          <Badge key={s.id}>{s.name}</Badge>
                        ))}
                        {!b.seriesList.length && <span className="au-muted">None</span>}
                      </div>
                    </td>
                    <td data-label="Products" className="au-num">
                      <StatusBadge tone={b.productCount ? 'info' : 'neutral'}>{b.productCount ?? 0}</StatusBadge>
                    </td>
                    <td data-label="Actions">
                      <div className="au-actions">
                        <AdminButton size="sm" onClick={() => setEditor(b)}>
                          Edit
                        </AdminButton>
                        <AdminButton
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setActionError('');
                            setDeleting(b);
                          }}
                        >
                          Delete
                        </AdminButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editor !== undefined && (
        <BrandEditorModal
          brand={editor}
          onClose={() => setEditor(undefined)}
          onSaved={saved => {
            setEditor(undefined);
            setNotice(`Brand "${saved.name}" saved.`);
            reload();
          }}
        />
      )}

      {deleting && (
        <AdminModal title={`Delete "${deleting.name}"?`} onClose={() => !busy && setDeleting(null)}>
          <div className="au-stack">
            {deleting.productCount && deleting.productCount > 0 ? (
              <p className="au-error">
                This brand is associated with <strong>{deleting.productCount}</strong> existing product(s) and cannot be
                deleted. Reassign those products to another brand first.
              </p>
            ) : (
              <p>Are you sure you want to delete this brand? This cannot be undone.</p>
            )}
            {actionError && (
              <p role="alert" className="au-error">
                {actionError}
              </p>
            )}
            <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
              <AdminButton disabled={busy} onClick={() => setDeleting(null)}>
                Cancel
              </AdminButton>
              <AdminButton
                variant="danger"
                disabled={busy || Boolean(deleting.productCount && deleting.productCount > 0)}
                onClick={() => void confirmDelete()}
              >
                {busy ? 'Deleting…' : 'Delete brand'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

type CategoryRow = Pick<Category, 'id' | 'slug' | 'name' | 'description'> & { parentName?: string };
const empty = { name: '', slug: '', description: '', parentId: '' };

function CategoryManager() {
  const [roots, setRoots] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<CategoryRow>();
  const [deleting, setDeleting] = useState<CategoryRow>();
  const [form, setForm] = useState(empty);
  const writing = useRef(false);

  useEffect(() => {
    let current = true;
    fetchCategories()
      .then(rows => {
        if (current) setRoots(rows);
      })
      .catch((e: unknown) => {
        if (current) setError(e instanceof Error ? e.message : 'Could not load categories.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [reload]);

  function refresh() {
    setError('');
    setLoading(true);
    setReload(value => value + 1);
  }

  async function mutate(remove: boolean) {
    if (writing.current || (remove && !deleting)) return;
    writing.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    const details = { name: form.name, description: form.description };
    try {
      if (remove && deleting) {
        await api(`/api/admin/categories/${encodeURIComponent(deleting.slug)}`, 'DELETE');
      } else if (editing) {
        await api(`/api/admin/categories/${encodeURIComponent(editing.slug)}`, 'PATCH', details);
      } else {
        await api('/api/admin/categories', 'POST', { ...details, slug: form.slug, parentId: form.parentId || null });
      }
      setNotice(remove ? 'Category deleted.' : 'Category saved.');
      setEditing(undefined);
      setDeleting(undefined);
      setForm(empty);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the category.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  const rows: CategoryRow[] = roots.flatMap(root => [
    root,
    ...root.subcategories.map(child => ({
      ...child,
      description: child.description ?? '',
      parentName: root.name,
    })),
  ]);

  return (
    <div className="au-stack">
      <PageHeading title="Categories" description="Organize storefront hardware categories and subcategories." />

      {error && !deleting && (
        <Panel>
          <p role="alert" className="au-error">
            {error}{' '}
            <AdminButton size="sm" onClick={refresh} disabled={loading}>
              Reload categories
            </AdminButton>
          </p>
        </Panel>
      )}
      {notice && (
        <Panel>
          <p role="status">{notice}</p>
        </Panel>
      )}

      <Panel
        title={editing ? `Edit "${editing.name}"` : 'Add category'}
        subtitle="Create top-level categories or attach subcategories to an existing parent."
      >
        <form
          className="au-stack"
          onSubmit={event => {
            event.preventDefault();
            void mutate(false);
          }}
        >
          <div className="au-grid-2">
            <Field label="Name">
              <input
                required
                disabled={saving || loading}
                maxLength={180}
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            {!editing && (
              <>
                <Field label="Slug" help="Lowercase letters, numbers and hyphens.">
                  <input
                    required
                    disabled={saving || loading}
                    pattern="[a-z0-9]+(-[a-z0-9]+)*"
                    maxLength={96}
                    value={form.slug}
                    onChange={e => setForm({ ...form, slug: e.target.value })}
                  />
                </Field>
                <Field label="Parent category">
                  <select
                    id="category-parent"
                    disabled={saving || loading}
                    value={form.parentId}
                    onChange={e => setForm({ ...form, parentId: e.target.value })}
                  >
                    <option value="">None (top-level category)</option>
                    {roots.map(root => (
                      <option value={root.slug} key={root.id}>
                        {root.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <Field label="Description">
              <input
                disabled={saving || loading}
                maxLength={4000}
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
              />
            </Field>
          </div>
          <div className="au-actions">
            <button type="submit" className="au-button primary" disabled={saving || loading}>
              {saving ? 'Saving…' : editing ? 'Update category' : 'Save category'}
            </button>
            {editing && (
              <AdminButton
                disabled={saving}
                onClick={() => {
                  setEditing(undefined);
                  setForm(empty);
                }}
              >
                Cancel edit
              </AdminButton>
            )}
          </div>
        </form>
      </Panel>

      {deleting && (
        <AdminModal title="Delete category?" onClose={() => { if (!saving) { setDeleting(undefined); setError(''); } }}>
          <div className="au-stack">
            <p>
              Are you sure you want to delete <strong>{deleting.name}</strong>? Categories in use by products or
              subcategories cannot be removed.
            </p>
            {error && <p role="alert" className="au-error">{error}</p>}
            <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
              <AdminButton disabled={saving} onClick={() => { setDeleting(undefined); setError(''); }}>
                Keep category
              </AdminButton>
              <AdminButton variant="danger" disabled={saving} onClick={() => void mutate(true)}>
                {saving ? 'Deleting…' : 'Confirm delete'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}

      <AdminList
        hideHeading
        title="Categories"
        rows={rows}
        loading={loading}
        searchText={row => `${row.name} ${row.slug} ${row.parentName ?? ''}`}
        columns={[
          {
            key: 'name',
            label: 'Category',
            sortValue: row => row.name,
            render: row => (
              <div>
                <strong>{row.name}</strong>
                <small className="block au-muted">{row.slug}</small>
              </div>
            ),
          },
          {
            key: 'parent',
            label: 'Parent',
            render: row => (row.parentName ? <Badge>{row.parentName}</Badge> : <span className="au-muted">Top-level</span>),
          },
          { key: 'description', label: 'Description', render: row => row.description || '—' },
          {
            key: 'actions',
            label: 'Actions',
            render: row => (
              <div className="au-actions">
                <AdminButton
                  size="sm"
                  disabled={saving || loading}
                  onClick={() => {
                    setEditing(row);
                    setDeleting(undefined);
                    setForm({ ...empty, ...row });
                  }}
                >
                  Edit
                </AdminButton>
                <AdminButton
                  size="sm"
                  variant="danger"
                  disabled={saving || loading}
                  onClick={() => setDeleting(row)}
                >
                  Delete
                </AdminButton>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
