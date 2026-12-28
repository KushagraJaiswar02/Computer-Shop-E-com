import React, { useEffect, useState } from 'react';
import { MessageSquare, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useLoad } from '../../features/checkout/Orders';
import { api } from '../../services/api';
import type { HardwareEnquiry } from '../../types';
import { formatDate } from '../../lib/utils';
import { AdminButton, AdminModal, Badge, EmptyState, LoadingSkeleton, PageHeading, PaginationBar, Panel, StatusBadge, type StatusTone } from './AdminUi';

const statuses: HardwareEnquiry['status'][] = ['New', 'In Review', 'Quotation Sent', 'Closed'];
const tone = (status: string): StatusTone =>
  status === 'New' ? 'info' : status === 'In Review' ? 'warning' : status === 'Closed' ? 'success' : 'neutral';

export const AdminEnquiriesPage: React.FC = () => {
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') || '');
  const [query, setQuery] = useState(search.trim());
  const [status, setStatus] = useState(params.get('status') || '');
  // Follow links that change the query while this page is already open.
  useEffect(() => { setSearch(params.get('q') || ''); setStatus(params.get('status') || ''); }, [params]);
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
  const { data, error, reload } = useLoad<{ enquiries: HardwareEnquiry[]; total: number }>(`/api/admin/enquiries?${filters}`);
  const update = async (row: HardwareEnquiry, next: HardwareEnquiry['status']) => {
    setSaving(true); setSaveError('');
    try {
      await api(`/api/admin/enquiries/${encodeURIComponent(row.id)}`, 'PATCH', { status: next });
      setSelected({ ...row, status: next });
      reload();
    } catch (failure) { setSaveError(failure instanceof Error ? failure.message : 'The status was not saved.'); }
    finally { setSaving(false); }
  };
  return (
    <div className="au-stack">
      <PageHeading title="Enquiries" description="Product requests and business enquiries sent from the website. New ones are not emailed, so check here regularly." />
      <div className="au-toolbar">
        <label className="au-search">
          <Search size={16} />
          <input aria-label="Search enquiries" placeholder="Search name, email, phone or message…" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <select aria-label="Filter enquiry status" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="open">Open enquiries</option>
          {statuses.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
      {error && <Panel><p role="alert" className="au-error">{error} <AdminButton size="sm" onClick={reload}>Retry</AdminButton></p></Panel>}
      {!data && !error && <LoadingSkeleton rows={5} label="Loading enquiries" />}
      {data && !data.enquiries.length && (
        <EmptyState icon={<MessageSquare size={20} />} title={query || status ? 'No matching enquiries' : 'No enquiries yet'}
          description={query || status ? 'Try another search or status.' : 'Customer enquiries will appear here.'} />
      )}
      {!!data?.enquiries.length && (
        <div className="au-table-wrap">
          <table className="au-table">
            <thead><tr><th>Customer</th><th>Request</th><th>Received</th><th>Status</th><th>Details</th></tr></thead>
            <tbody>
              {data.enquiries.map(row => (
                <tr key={row.id}>
                  <td data-label="Customer"><strong>{row.customerName}</strong><small className="block au-muted">{row.companyName || row.email}</small></td>
                  <td data-label="Request">{row.enquiryType.replace(/_/g, ' ')}<small className="block au-muted">{row.message.slice(0, 90)}{row.message.length > 90 ? '…' : ''}</small></td>
                  <td data-label="Received" className="au-muted">{formatDate(row.createdAt)}</td>
                  <td data-label="Status"><StatusBadge tone={tone(row.status)} dot>{row.status}</StatusBadge></td>
                  <td data-label="Details"><AdminButton size="sm" onClick={() => { setSaveError(''); setSelected(row); }}>View enquiry</AdminButton></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <PaginationBar page={page} total={data.total} label="enquiries" onPageChange={setPage} />}
      {selected && (
        <AdminModal title={`Enquiry from ${selected.customerName}`} onClose={() => setSelected(null)}>
          <div className="au-stack">
            <div className="au-actions"><Badge>{selected.enquiryType.replace(/_/g, ' ')}</Badge><span className="au-muted">{formatDate(selected.createdAt)}</span></div>
            <Panel title="Customer message"><p className="whitespace-pre-wrap break-words">{selected.message}</p></Panel>
            <Panel title="Contact details">
              <p><strong>{selected.customerName}</strong>{selected.companyName && <><br />{selected.companyName}</>}<br />{selected.email}<br />{selected.phone}</p>
              {selected.targetBudget && <p className="mt-3"><strong>Budget:</strong> {selected.targetBudget}</p>}
            </Panel>
            <label>Status
              <select aria-label="Enquiry status" disabled={saving} value={selected.status} onChange={event => update(selected, event.target.value as HardwareEnquiry['status'])}>
                {statuses.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            {saveError && <p role="alert" className="au-error">{saveError}</p>}
          </div>
        </AdminModal>
      )}
    </div>
  );
};
