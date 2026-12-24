import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CircleDollarSign,
  Home,
  PackagePlus,
  RefreshCw,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useLoad } from '../../features/checkout/Orders';
import { formatPrice } from '../../lib/utils';
import {
  AdminButton,
  KpiCard,
  LoadingSkeleton,
  PageHeading,
  Panel,
  StatusBadge,
  type StatusTone,
} from './AdminUi';

type OverviewData = {
  customers: Record<string, number>;
  products: Record<string, number>;
  orders: Record<string, number>;
  payments: Record<string, number>;
  refunds: Record<string, number>;
  recent: { _id: string; status: string; paymentStatus: string; createdAt: string }[];
};

type OrderSummary = {
  id: string;
  status: string;
  paymentStatus: string;
  totalMinor: number;
  createdAt: string;
};

type StockProduct = {
  id: string;
  name: string;
  sku: string;
  stock: number;
  reserved: number;
};

type ActivityEvent = {
  id: string;
  type: string;
  action: string;
  entityId: string;
  actorId?: string;
  at: string;
};

type RangeKey = '7d' | '30d' | 'all';

function utcDateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function statusTone(status: string): StatusTone {
  if (['delivered', 'paid', 'cash_collected', 'confirmed'].includes(status)) return 'success';
  if (['processing', 'shipped'].includes(status)) return 'info';
  if (['awaiting_payment', 'pending'].includes(status)) return 'warning';
  if (['cancelled', 'expired', 'failed'].includes(status)) return 'danger';
  return 'neutral';
}

export function AdminDashboardOverview() {
  const [range, setRange] = useState<RangeKey>('30d');

  const { data, error, reload } = useLoad<OverviewData>('/api/admin/overview');

  const ordersQuery = useMemo(() => {
    const params = new URLSearchParams({ page: '1', limit: '50', sort: 'date-desc' });
    if (range === '7d') params.set('from', utcDateDaysAgo(7));
    if (range === '30d') params.set('from', utcDateDaysAgo(30));
    return `/api/admin/orders?${params}` as const;
  }, [range]);

  const { data: rangeOrders, error: ordersError } = useLoad<{ orders: OrderSummary[]; total: number }>(ordersQuery);
  const { data: lowStockData } = useLoad<{ products: StockProduct[]; total: number }>('/api/admin/products?stock=low&limit=5&sort=stock-asc');
  const { data: activityData } = useLoad<{ events: ActivityEvent[]; total: number }>('/api/admin/activity?page=1&limit=5');

  const val = (row: Record<string, number> | undefined, key: string) => row?.[key] ?? 0;

  const attentionCount = val(data?.products, 'low') + val(data?.products, 'out');
  const excludedPayments = val(data?.payments, 'excluded');
  const excludedRefunds = val(data?.refunds, 'excluded');

  const analytics = useMemo(() => {
    const list = rangeOrders?.orders ?? [];
    const activeOrders = list.filter(o => !['cancelled', 'expired'].includes(o.status));
    const orderTotalMinor = activeOrders.reduce((sum, o) => sum + (o.totalMinor ?? 0), 0);
    const counts = new Map<string, number>();
    for (const o of list) {
      counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
    }
    const maxCount = Math.max(1, ...counts.values());
    const breakdown = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([status, count]) => ({
        status,
        count,
        pct: Math.round((count / maxCount) * 100),
      }));
    return {
      totalInRange: rangeOrders?.total ?? 0,
      sampleSize: list.length,
      orderTotalMinor,
      breakdown,
    };
  }, [rangeOrders]);

  return (
    <div className="au-stack">
      <PageHeading
        title="Dashboard"
        description="Key store health, order analytics, and items requiring administrative attention."
        action={
          <AdminButton size="sm" onClick={reload}>
            <RefreshCw size={14} /> Refresh
          </AdminButton>
        }
      />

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
        <LoadingSkeleton rows={4} label="Loading dashboard overview" />
      ) : (
        data && (
          <>
            {/* 4 Primary KPIs */}
            <div className="au-kpi-grid">
              <KpiCard
                label="Revenue"
                value={formatPrice(val(data.payments, 'amount') / 100)}
                hint={`Refunds processed: ${formatPrice(val(data.refunds, 'amount') / 100)}`}
                icon={<CircleDollarSign size={16} />}
                tone="accent"
                to="/admin/payments"
              />
              <KpiCard
                label="Orders"
                value={val(data.orders, 'total')}
                hint={`${val(data.orders, 'fulfilment')} awaiting fulfilment · ${val(data.orders, 'pending')} pending`}
                icon={<ShoppingBag size={16} />}
                to="/admin/orders"
              />
              <KpiCard
                label="Customers"
                value={val(data.customers, 'total')}
                hint={`${val(data.customers, 'active')} active · ${val(data.customers, 'suspended')} suspended`}
                icon={<Users size={16} />}
                to="/admin/customers"
              />
              <KpiCard
                label="Needs Attention"
                value={attentionCount}
                hint={`${val(data.products, 'low')} low stock (1–4) · ${val(data.products, 'out')} out of stock`}
                icon={<AlertTriangle size={16} />}
                tone={attentionCount > 0 ? 'warning' : 'default'}
                to="/admin/inventory?stock=low"
              />
            </div>

            {(excludedPayments > 0 || excludedRefunds > 0) && (
              <Panel>
                <div className="au-activity" style={{ padding: 0 }}>
                  <div>
                    <strong>Reconciliation notice</strong>
                    <small>
                      {excludedPayments} captured payments and {excludedRefunds} processed refunds have incomplete or conflicting matching records and are excluded from Revenue.
                    </small>
                  </div>
                  <Link className="au-link" to="/admin/payment-exceptions">
                    Review exceptions →
                  </Link>
                </div>
              </Panel>
            )}

            <div className="au-grid-dash">
              {/* Left Column: Analytics & Recent Orders */}
              <div className="au-stack">
                <Panel
                  title="Order & revenue analytics"
                  subtitle={
                    range === 'all'
                      ? 'All recorded orders'
                      : `Orders placed in the last ${range === '7d' ? '7 days' : '30 days'} (UTC)`
                  }
                  action={
                    <div className="au-segmented" role="group" aria-label="Analytics time range">
                      {(['7d', '30d', 'all'] as const).map(key => (
                        <button
                          key={key}
                          type="button"
                          className={range === key ? 'active' : ''}
                          onClick={() => setRange(key)}
                        >
                          {key === '7d' ? '7D' : key === '30d' ? '30D' : 'All'}
                        </button>
                      ))}
                    </div>
                  }
                >
                  {ordersError ? (
                    <p role="alert" className="au-error">{ordersError}</p>
                  ) : !rangeOrders ? (
                    <LoadingSkeleton rows={3} label="Loading analytics" />
                  ) : (
                    <div className="au-stack" style={{ gap: '16px' }}>
                      <div className="au-grid-2" style={{ gap: '12px' }}>
                        <div className="au-preview" style={{ padding: '14px' }}>
                          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>Orders in range</span>
                          <div className="au-num" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: '4px' }}>
                            {analytics.totalInRange}
                          </div>
                        </div>
                        <div className="au-preview" style={{ padding: '14px' }}>
                          <span className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>Active order value</span>
                          <div className="au-num" style={{ fontSize: '1.35rem', fontWeight: 700, marginTop: '4px' }}>
                            {formatPrice(analytics.orderTotalMinor / 100)}
                          </div>
                        </div>
                      </div>

                      {analytics.breakdown.length === 0 ? (
                        <p className="au-muted">No orders recorded in this period.</p>
                      ) : (
                        <div className="au-bar-chart">
                          {analytics.breakdown.map(item => (
                            <div className="au-bar-row" key={item.status}>
                              <div className="au-bar-label">
                                <span style={{ textTransform: 'capitalize' }}>{item.status.replace(/_/g, ' ')}</span>
                                <span className="au-num au-muted">{item.count}</span>
                              </div>
                              <div className="au-bar-track">
                                <div className="au-bar-fill" style={{ width: `${item.pct}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {analytics.totalInRange > analytics.sampleSize && (
                        <p className="au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                          Status breakdown reflects the latest {analytics.sampleSize} of {analytics.totalInRange} orders in this range.
                        </p>
                      )}
                    </div>
                  )}
                </Panel>

                <Panel
                  title="Recent orders"
                  subtitle="Latest customer orders in the database"
                  action={
                    <Link className="au-link" to="/admin/orders" style={{ fontSize: 'var(--text-xs)' }}>
                      View all →
                    </Link>
                  }
                >
                  {data.recent.length === 0 ? (
                    <p className="au-muted">No orders yet.</p>
                  ) : (
                    <div>
                      {data.recent.map(order => (
                        <Link
                          className="au-activity"
                          key={order._id}
                          to={`/admin/orders?order=${encodeURIComponent(order._id)}`}
                        >
                          <div>
                            <strong className="au-num">{order._id}</strong>
                            <small>{new Date(order.createdAt).toLocaleString()}</small>
                          </div>
                          <div className="au-actions">
                            <StatusBadge tone={statusTone(order.status)}>
                              {order.status.replace(/_/g, ' ')}
                            </StatusBadge>
                            <StatusBadge tone={statusTone(order.paymentStatus)}>
                              {order.paymentStatus.replace(/_/g, ' ')}
                            </StatusBadge>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>

              {/* Right Column: Alerts, Activity, Quick Actions */}
              <div className="au-stack">
                <Panel
                  title="Low-stock alerts"
                  subtitle="Products with 1–4 available units"
                  action={
                    <Link className="au-link" to="/admin/inventory?stock=low" style={{ fontSize: 'var(--text-xs)' }}>
                      View all →
                    </Link>
                  }
                >
                  {!lowStockData ? (
                    <LoadingSkeleton rows={2} label="Loading low stock alerts" />
                  ) : lowStockData.products.length === 0 ? (
                    <p className="au-muted">
                      No low-stock products right now.
                      {val(data.products, 'out') > 0 && (
                        <> <Link className="au-link" to="/admin/inventory">{val(data.products, 'out')} out of stock</Link>.</>
                      )}
                    </p>
                  ) : (
                    <div>
                      {lowStockData.products.map(product => (
                        <Link
                          className="au-activity"
                          key={product.id}
                          to={`/admin/inventory/${encodeURIComponent(product.id)}`}
                        >
                          <div>
                            <strong>{product.name}</strong>
                            <small>{product.sku} · {product.reserved} reserved</small>
                          </div>
                          <StatusBadge tone="warning" dot>{product.stock} left</StatusBadge>
                        </Link>
                      ))}
                    </div>
                  )}
                </Panel>

                <Panel
                  title="Recent activity"
                  subtitle="Latest audit events"
                  action={
                    <Link className="au-link" to="/admin/history" style={{ fontSize: 'var(--text-xs)' }}>
                      Full log →
                    </Link>
                  }
                >
                  {!activityData ? (
                    <LoadingSkeleton rows={2} label="Loading recent activity" />
                  ) : activityData.events.length === 0 ? (
                    <p className="au-muted">No recorded activity yet.</p>
                  ) : (
                    <div>
                      {activityData.events.map(event => (
                        <div className="au-activity" key={`${event.type}-${event.id}`}>
                          <div>
                            <strong style={{ textTransform: 'capitalize' }}>{event.action.replace(/[._]/g, ' ')}</strong>
                            <small>{event.type} · {new Date(event.at).toLocaleString()}</small>
                          </div>
                          <StatusBadge tone="neutral">{event.type}</StatusBadge>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>

                <Panel title="Quick actions" subtitle="Jump straight to common workflows">
                  <div className="au-quick-actions">
                    <Link className="au-quick-link" to="/admin/products">
                      <PackagePlus size={16} />
                      <span>Manage products</span>
                    </Link>
                    <Link className="au-quick-link" to="/admin/orders">
                      <ShoppingBag size={16} />
                      <span>Process orders</span>
                    </Link>
                    <Link className="au-quick-link" to="/admin/inventory">
                      <Boxes size={16} />
                      <span>Adjust inventory</span>
                    </Link>
                    <Link className="au-quick-link" to="/admin/homepage-builder">
                      <Home size={16} />
                      <span>Edit storefront</span>
                    </Link>
                  </div>
                </Panel>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
