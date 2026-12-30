import { formatDateTime } from '../../lib/utils';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useLoad } from '../../features/checkout/Orders';
import {
  AdminButton,
  EmptyState,
  LoadingSkeleton,
  PageHeading,
  PaginationBar,
  Panel,
  StatusBadge,
} from './AdminUi';

type Event = {
  id: string;
  type: string;
  action: string;
  entityId: string;
  actorId?: string;
  at: string;
  linkedOrder?: boolean;
};

export function AdminHistoryPage() {
  const [page, setPage] = useState(1);
  const [type, setType] = useState('');
  const [actor, setActor] = useState('');
  const [entity, setEntity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const params = new URLSearchParams({ page: String(page), limit: '20' });
  if (type) params.set('type', type);
  if (actor.trim()) params.set('actor', actor.trim());
  if (entity.trim()) params.set('entity', entity.trim());
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const { data, error, reload } = useLoad<{ events: Event[]; total: number }>(`/api/admin/activity?${params}`);
  const set = (fn: (v: string) => void, v: string) => {
    fn(v);
    setPage(1);
  };

  return (
    <div className="au-stack">
      <PageHeading
        title="Activity log"
        description="Recorded catalogue, stock, order, payment and customer-security events (India time)."
      />

      <div className="au-toolbar">
        <select aria-label="Event type" value={type} onChange={e => set(setType, e.target.value)}>
          <option value="">All event types</option>
          {['product', 'inventory', 'order', 'payment', 'customer'].map(v => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <input
          aria-label="Administrator ID"
          placeholder="Exact actor ID"
          value={actor}
          onChange={e => set(setActor, e.target.value)}
        />
        <input
          aria-label="Entity ID"
          placeholder="Exact entity ID"
          value={entity}
          onChange={e => set(setEntity, e.target.value)}
        />
        <label className="au-actions" style={{ gap: '6px' }}>
          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>From</span>
          <input type="date" value={from} onChange={e => set(setFrom, e.target.value)} />
        </label>
        <label className="au-actions" style={{ gap: '6px' }}>
          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>To</span>
          <input type="date" value={to} onChange={e => set(setTo, e.target.value)} />
        </label>
      </div>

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
        <LoadingSkeleton rows={5} label="Loading activity" />
      ) : data?.events.length === 0 ? (
        <EmptyState
          icon={<Clock size={20} />}
          title="No activity matches these filters"
          description="Try clearing the date range or actor/entity filters."
        />
      ) : (
        data && (
          <>
            <Panel>
              {data.events.map(e => (
                <div className="au-activity" key={`${e.type}-${e.id}`}>
                  <div>
                    <strong style={{ textTransform: 'capitalize' }}>{e.action.replace(/[._]/g, ' ')}</strong>
                    <small>
                      {formatDateTime(e.at)} · Actor: {e.actorId || 'Not recorded'} · Entity:{' '}
                      <span className="au-num">{e.entityId}</span>
                    </small>
                  </div>
                  <div className="au-actions">
                    <StatusBadge tone="neutral">{e.type}</StatusBadge>
                    {e.type === 'product' || e.type === 'inventory' ? (
                      <Link className="au-link" to={`/admin/inventory/${encodeURIComponent(e.entityId)}`}>
                        View product →
                      </Link>
                    ) : e.type === 'order' || (e.type === 'payment' && e.linkedOrder !== false) ? (
                      <Link className="au-link" to={`/admin/orders?order=${encodeURIComponent(e.entityId)}`}>
                        View order →
                      </Link>
                    ) : e.type === 'customer' ? (
                      <Link className="au-link" to={`/admin/customers?customer=${encodeURIComponent(e.entityId)}`}>
                        View customer →
                      </Link>
                    ) : null}
                  </div>
                </div>
              ))}
            </Panel>
            <PaginationBar page={page} total={data.total} label="events" onPageChange={setPage} />
          </>
        )
      )}
    </div>
  );
}
