import { useRef, useState } from 'react';
import { Archive, Trash2 } from 'lucide-react';
import { useLoad } from '../../features/checkout/Orders';
import { api } from '../../services/api';
import {
  AdminButton,
  AdminModal,
  EmptyState,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
} from './AdminUi';

type Product = { id: string; name: string; sku: string; stock: number; reserved: number };

export function AdminArchivePage() {
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [deleting, setDeleting] = useState<Product | null>(null);
  const lock = useRef(false);
  const { data, error, reload } = useLoad<{ products: Product[]; total: number }>(
    `/api/admin/products?publication=archived&page=${page}&limit=20`
  );

  async function restore(p: Product) {
    if (lock.current || !window.confirm(`Restore ${p.name} as an unpublished draft?`)) return;
    lock.current = true;
    setBusy(p.id);
    setFailure('');
    setNotice('');
    try {
      await api(`/api/admin/products/${encodeURIComponent(p.id)}/restore`, 'POST', {});
      setNotice('Product restored as an unpublished draft.');
      reload();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not restore product.');
    } finally {
      lock.current = false;
      setBusy('');
    }
  }

  async function confirmDelete() {
    if (!deleting || lock.current) return;
    lock.current = true;
    setBusy(deleting.id);
    setFailure('');
    setNotice('');
    try {
      await api(`/api/admin/products/${encodeURIComponent(deleting.id)}/permanent`, 'DELETE', {});
      setNotice(`Product "${deleting.name}" permanently deleted.`);
      setDeleting(null);
      reload();
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not delete product.');
      setDeleting(null);
    } finally {
      lock.current = false;
      setBusy('');
    }
  }

  return (
    <div className="au-stack">
      <PageHeading
        title="Archive"
        description="Archived products are hidden from the storefront. Restore them as drafts or permanently delete unused items."
      />

      {notice && (
        <Panel>
          <p role="status">{notice}</p>
        </Panel>
      )}
      {(error || failure) && (
        <Panel>
          <p role="alert" className="au-error">
            {error || failure}{' '}
            {error && (
              <AdminButton size="sm" onClick={reload}>
                Retry
              </AdminButton>
            )}
          </p>
        </Panel>
      )}

      {!data && !error ? (
        <LoadingSkeleton rows={4} label="Loading archive" />
      ) : data?.products.length === 0 ? (
        <EmptyState
          icon={<Archive size={20} />}
          title="No archived products"
          description="Products you archive from the catalogue will appear here so they can be restored or deleted later."
        />
      ) : (
        data && (
          <>
            <Panel>
              {data.products.map(p => (
                <div className="au-activity" key={p.id}>
                  <div>
                    <strong>{p.name}</strong>
                    <small className="au-num">
                      {p.sku} · Available {p.stock} · Reserved {p.reserved}
                    </small>
                  </div>
                  <div className="au-actions">
                    <StatusBadge tone="neutral">Archived</StatusBadge>
                    <AdminButton size="sm" disabled={!!busy} onClick={() => void restore(p)}>
                      {busy === p.id ? 'Restoring…' : 'Restore draft'}
                    </AdminButton>
                    <AdminButton
                      size="sm"
                      variant="danger"
                      disabled={!!busy}
                      onClick={() => setDeleting(p)}
                    >
                      <Trash2 size={13} /> Delete permanently
                    </AdminButton>
                  </div>
                </div>
              ))}
            </Panel>
            <PaginationBar total={data.total} page={page} pageSize={20} label="products" onPageChange={setPage} />
          </>
        )
      )}

      {deleting && (
        <AdminModal title={`Permanently delete "${deleting.name}"?`} onClose={() => !busy && setDeleting(null)}>
          <div className="au-stack">
            <p>
              This permanently removes the product from the catalogue. Products referenced by existing customer orders or
              with reserved stock cannot be deleted.
            </p>
            <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
              <AdminButton disabled={!!busy} onClick={() => setDeleting(null)}>
                Cancel
              </AdminButton>
              <AdminButton variant="danger" disabled={!!busy} onClick={() => void confirmDelete()}>
                {busy === deleting.id ? 'Deleting…' : 'Delete permanently'}
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
}
