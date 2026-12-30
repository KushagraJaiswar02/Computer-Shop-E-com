import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CircleDollarSign,
  Home,
  MessageSquare,
  PackagePlus,
  RefreshCw,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { useLoad } from '../../features/checkout/Orders';
import { formatDate, formatDateTime, formatPrice } from '../../lib/utils';
import {
  AdminButton,
  KpiCard,
  LoadingSkeleton,
  PageHeading,
  Panel,
  StatusBadge,
  type StatusTone,
} from './AdminUi';

type SalesDay = { date: string; orders: number; amount: number };
type OverviewData = {
  customers: Record<string, number>;
  products: Record<string, number>;
  orders: Record<string, number>;
  payments: Record<string, number>;
  refunds: Record<string, number>;
  recent: { _id: string; status: string; paymentStatus: string; createdAt: string; totalMinor: number; items?: { name: string; quantity: number }[]; shippingAddress?: { fullName: string } }[];
  sales: { today: SalesDay; days: SalesDay[] };
  enquiries: { new: number };
  topProducts: { id: string; name: string; units: number; amount: number }[];
  mail?: { enabled: boolean; failed: number; waiting: number };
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

function statusTone(status: string): StatusTone {
  if (['delivered', 'paid', 'cash_collected', 'confirmed'].includes(status)) return 'success';
  if (['processing', 'shipped'].includes(status)) return 'info';
  if (['awaiting_payment', 'pending'].includes(status)) return 'warning';
  if (['cancelled', 'expired', 'failed'].includes(status)) return 'danger';
  return 'neutral';
}

export function AdminDashboardOverview() {
  const { data, error, reload } = useLoad<OverviewData>('/api/admin/overview');

  const { data: lowStockData } = useLoad<{ products: StockProduct[]; total: number }>('/api/admin/products?stock=low&limit=5&sort=stock-asc');
  const { data: activityData } = useLoad<{ events: ActivityEvent[]; total: number }>('/api/admin/activity?page=1&limit=5');

  const val = (row: Record<string, number> | undefined, key: string) => row?.[key] ?? 0;

  const attentionCount = val(data?.products, 'low') + val(data?.products, 'out');
  const excludedPayments = val(data?.payments, 'excluded');
  const excludedRefunds = val(data?.refunds, 'excluded');

  const busiest = Math.max(1, ...(data?.sales.days.map(day => day.amount) ?? []));
  const newEnquiries = data?.enquiries.new ?? 0;

  return (
    <div className="au-stack">
      <PageHeading
        title="Dashboard"
        description="Today's sales, orders to fulfil, and anything that needs you."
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
            {/* Primary KPIs */}
            <div className="au-kpi-grid">
              <KpiCard
                label="Sales today"
                value={formatPrice(data.sales.today.amount / 100)}
                hint={`${data.sales.today.orders} paid ${data.sales.today.orders === 1 ? 'order' : 'orders'} today`}
                icon={<ShoppingBag size={16} />}
                tone="accent"
                to="/admin/orders"
              />
              <KpiCard
                label="Revenue"
                value={formatPrice(val(data.payments, 'amount') / 100)}
                hint={`Refunds processed: ${formatPrice(val(data.refunds, 'amount') / 100)}`}
                icon={<CircleDollarSign size={16} />}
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
                label="New enquiries"
                value={newEnquiries}
                hint={newEnquiries ? 'Waiting for a reply' : 'Nothing waiting'}
                icon={<MessageSquare size={16} />}
                tone={newEnquiries ? 'warning' : 'default'}
                to="/admin/enquiries?status=New"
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

            {data.mail && (!data.mail.enabled || data.mail.failed > 0) && (
              <Panel>
                <p role="alert" className="au-error">{data.mail.enabled
                  ? `${data.mail.failed} emails could not be delivered in the last 7 days. Check the email provider and the recipient addresses.`
                  : 'Email is not set up, so customers cannot confirm their address or place orders. Ask the person who runs the server to set the mail settings.'}</p>
              </Panel>
            )}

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
                <Panel title="Sales in the last 7 days" subtitle="Paid orders by the day they were placed (India time). Cancelled and returned orders are left out.">
                  <div className="au-bar-chart">
                    {data.sales.days.map(day => (
                      <div className="au-bar-row" key={day.date}>
                        <div className="au-bar-label">
                          <span>{day.date === data.sales.today.date ? 'Today' : formatDate(day.date + 'T00:00:00+05:30')}</span>
                          <span className="au-num au-muted">{day.orders} {day.orders === 1 ? 'order' : 'orders'} · {formatPrice(day.amount / 100)}</span>
                        </div>
                        <div className="au-bar-track"><div className="au-bar-fill" style={{ width: `${Math.round(day.amount / busiest * 100)}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </Panel>

                <Panel title="Best sellers" subtitle="Units in paid orders over the last 30 days">
                  {data.topProducts.length === 0 ? <p className="au-muted">No paid orders in the last 30 days.</p> : data.topProducts.map(product => (
                    <Link className="au-activity" key={product.id} to={`/admin/inventory/${encodeURIComponent(product.id)}`}>
                      <div><strong>{product.name}</strong><small>{formatPrice(product.amount / 100)}</small></div>
                      <StatusBadge>{product.units} sold</StatusBadge>
                    </Link>
                  ))}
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
                            <strong>{order.items?.[0] ? `${order.items[0].quantity} × ${order.items[0].name}` : 'Order'}{(order.items?.length ?? 0) > 1 && ` + ${order.items!.length - 1} more`}</strong>
                            <small>{order.shippingAddress?.fullName ?? 'Customer'} · {formatPrice(order.totalMinor / 100)} · {formatDateTime(order.createdAt)}</small>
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
                            <small>{event.type} · {formatDateTime(event.at)}</small>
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
