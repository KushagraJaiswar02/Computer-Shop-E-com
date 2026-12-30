import React, { useEffect, useState } from 'react';
import { MessageSquare, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLoad } from '../../features/checkout/Orders';
import { api } from '../../services/api';
import type { HardwareEnquiry } from '../../types';
import { formatDateTime, formatPrice } from '../../lib/utils';
import { AdminButton, AdminModal, Badge, EmptyState, Field, LoadingSkeleton, PageHeading, PaginationBar, Panel, StatusBadge, type StatusTone } from './AdminUi';

const statuses: HardwareEnquiry['status'][] = ['New', 'Under Review', 'Quotation Sent', 'Resolved'];
const types: Partial<Record<HardwareEnquiry['enquiryType'], string>> = { product_question: 'Product question', component_availability: 'Part request', bulk_procurement: 'Business or bulk order' };
const typeLabel = (type: HardwareEnquiry['enquiryType']) => types[type] ?? type.replace(/_/g, ' ');
const tone = (status: string): StatusTone =>
  status === 'New' ? 'info' : status === 'Under Review' ? 'warning' : status === 'Resolved' ? 'success' : 'neutral';

export const AdminEnquiriesPage: React.FC = () => {
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') || '');
  const [query, setQuery] = useState(search.trim());
  const [status, setStatus] = useState(params.get('status') || '');
  // Follow links that change the query while this page is already open.
  useEffect(() => { setSearch(params.get('q') || ''); setStatus(params.get('status') || ''); }, [params]);
  const [type, setType] = useState(''), [sort, setSort] = useState('date-desc');
  const [note, setNote] = useState(''), [saved, setSaved] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<HardwareEnquiry | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const filters = new URLSearchParams({ page: String(page), limit: '20' });
  if (query) filters.set('q', query);
  if (status) filters.set('status', status);
  if (type) filters.set('type', type);
  if (sort !== 'date-desc') filters.set('sort', sort);
  const { data, error, reload } = useLoad<{ enquiries: HardwareEnquiry[]; total: number }>(`/api/admin/enquiries?${filters}`);
  const open = (row: HardwareEnquiry) => { setSaveError(''); setSaved(''); setNote(row.note ?? ''); setSelected(row); };
  const update = async (row: HardwareEnquiry, change: { status?: HardwareEnquiry['status']; note?: string }) => {
    setSaving(true); setSaveError(''); setSaved('');
    try {
      await api(`/api/admin/enquiries/${encodeURIComponent(row.id)}`, 'PATCH', change);
      setSelected({ ...row, ...change });
      setSaved(change.status ? `Marked ${change.status}.` : 'Note saved.');
      reload();
    } catch (failure) { setSaveError(failure instanceof Error ? failure.message : 'The change was not saved.'); }
    finally { setSaving(false); }
  };
  return (
    <div className="au-stack">
      <PageHeading title="Enquiries" description="Questions about products, part requests and business enquiries sent from the website." />
      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input aria-label="Search enquiries" placeholder="Search name, email, phone, product or message…" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <select aria-label="Filter enquiry status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="open">Open enquiries</option>
          {statuses.map(value => <option key={value}>{value}</option>)}
        </select>
        <select aria-label="Filter enquiry type" value={type} onChange={event => { setType(event.target.value); setPage(1); }}>
          <option value="">All types</option>
          {Object.entries(types).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
        <select aria-label="Sort enquiries" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
          <option value="date-desc">Newest first</option>
          <option value="date-asc">Oldest first</option>
        </select>
      </div>
      {error && <Panel><p role="alert" className="au-error">{error} <AdminButton size="sm" onClick={reload}>Retry</AdminButton></p></Panel>}
      {!data && !error && <LoadingSkeleton rows={5} label="Loading enquiries" />}
      {data && !data.enquiries.length && (
        <EmptyState icon={<MessageSquare size={20} />} title={query || status || type ? 'No matching enquiries' : 'No enquiries yet'}
          description={query || status || type ? 'Try another search, status or type.' : 'Customer enquiries will appear here.'} />
      )}
      {!!data?.enquiries.length && (
        <div className="au-table-wrap">
          <table className="au-table">
            <thead><tr><th>Customer</th><th>Request</th><th>Received</th><th>Status</th><th>Details</th></tr></thead>
            <tbody>
              {data.enquiries.map(row => (
                <tr key={row.id}>
                  <td data-label="Customer"><strong>{row.customerName}</strong><small className="block au-muted">{row.companyName || row.email}</small></td>
                  <td data-label="Request">{typeLabel(row.enquiryType)}{row.product && <strong className="block">{row.product.name}</strong>}<small className="block au-muted">{row.message.slice(0, 90)}{row.message.length > 90 ? '…' : ''}</small></td>
                  <td data-label="Received" className="au-muted">{formatDateTime(row.createdAt)}</td>
                  <td data-label="Status"><StatusBadge tone={tone(row.status)} dot>{row.status}</StatusBadge></td>
                  <td data-label="Details"><AdminButton size="sm" onClick={() => open(row)}>View enquiry</AdminButton></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <PaginationBar page={page} total={data.total} label="enquiries" onPageChange={setPage} />}
      {selected && (
        <AdminModal title={`Enquiry from ${selected.customerName}`} onClose={() => { if (note.trim() === (selected.note ?? '') || window.confirm('Close without saving your note?')) setSelected(null); }}>
          <div className="au-stack">
            <div className="au-actions"><Badge>{typeLabel(selected.enquiryType)}</Badge><span className="au-muted">{formatDateTime(selected.createdAt)}</span></div>
            {selected.product && (
              <Panel title="Product">
                <div className="au-actions">
                  {selected.product.imageUrl && <img src={selected.product.imageUrl} alt="" width={56} height={56} style={{ objectFit: 'contain' }} />}
                  <div><strong>{selected.product.name}</strong><small className="block au-muted">SKU {selected.product.sku} · {formatPrice(selected.product.priceMinor / 100)} when asked</small>
                    <Link className="au-link" to={`/admin/inventory/${encodeURIComponent(selected.product.id)}`}>View stock</Link></div>
                </div>
              </Panel>
            )}
            <Panel title="Customer message"><p className="whitespace-pre-wrap break-words">{selected.message}</p></Panel>
            <Panel title="Contact details">
              <p><strong>{selected.customerName}</strong>{selected.companyName && <><br />{selected.companyName}</>}<br /><a className="au-link" href={`mailto:${selected.email}`}>{selected.email}</a>{selected.phone && <><br /><a className="au-link" href={`tel:${selected.phone.replace(/[^+\d]/g, '')}`}>{selected.phone}</a></>}</p>
              <p className="au-muted">{selected.hasAccount ? 'Sent while signed in to a customer account.' : 'Sent without signing in, so the email address is not confirmed.'}</p>
              {selected.targetBudget && <p className="mt-3"><strong>Budget:</strong> {selected.targetBudget}</p>}
            </Panel>
            <label>Status
              <select aria-label="Enquiry status" disabled={saving} value={selected.status} onChange={event => update(selected, { status: event.target.value as HardwareEnquiry['status'] })}>
                {statuses.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <Field label="Private note" help="Only staff can see this.">
              <textarea rows={3} maxLength={2000} value={note} onChange={event => { setNote(event.target.value); setSaved(''); }} />
            </Field>
            <div className="au-actions"><AdminButton disabled={saving || note.trim() === (selected.note ?? '')} onClick={() => update(selected, { note: note.trim() })}>{saving ? 'Saving…' : 'Save note'}</AdminButton>{saved && <span role="status">{saved}</span>}</div>
            {saveError && <p role="alert" className="au-error">{saveError}</p>}
          </div>
        </AdminModal>
      )}
    </div>
  );
};
