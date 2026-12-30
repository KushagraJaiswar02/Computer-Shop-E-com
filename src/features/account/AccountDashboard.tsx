import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Heart,
  MapPin,
  MessageSquarePlus,
  Package,
  ShoppingBag,
} from 'lucide-react';
import { accountConfig, accountLabels } from '../../config/account';
import { formatDate, formatPrice } from '../../lib/utils';
import { useStore } from '../../context/StoreContext';
import { useLoad, type Order } from '../checkout/Orders';
import { useAuth } from './useAuth';
import { useAddresses, useProductRequests } from './hooks';
import {
  AccountError,
  AccountSkeleton,
  AccountStatus,
  buttonClass,
  linkClass,
  panelClass,
  secondaryClass,
} from './AccountUi';

export const AccountDashboard: React.FC = () => {
  const { user } = useAuth();
  const { wishlist } = useStore();
  const orders = useLoad<{ orders: Order[]; total: number }>('/api/orders?page=1&limit=3');
  const requests = useProductRequests();
  const addresses = useAddresses();
  const labels = accountLabels();

  if (!orders.data && !orders.error) return <AccountSkeleton label="Loading dashboard" />;
  if (orders.error) return <AccountError message={orders.error} retry={orders.reload} />;

  const totalOrders = orders.data?.total ?? orders.data?.orders.length ?? 0;
  const recentOrders = orders.data?.orders ?? [];
  const allRequests = requests.data ?? [];
  const recentRequests = allRequests.slice(0, 3);
  const addressCount = addresses.data?.length ?? 0;

  const stats = [
    {
      label: `Total ${labels.plural}`,
      value: totalOrders,
      to: '/account/orders',
      icon: Package,
    },
    {
      label: 'Wishlist Items',
      value: wishlist.length,
      to: '/account/wishlist',
      icon: Heart,
    },
    {
      label: 'Product Requests',
      value: requests.loading ? '—' : allRequests.length,
      to: '/account/requests',
      icon: MessageSquarePlus,
    },
    ...(accountConfig.SHOW_ADDRESSES
      ? [
          {
            label: 'Saved Addresses',
            value: addresses.loading ? '—' : addressCount,
            to: '/account/addresses',
            icon: MapPin,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <section className={`${panelClass} flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
        <div>
          <h1 className="text-2xl font-bold text-main dark:text-main">
            Hello, {user?.name.split(' ')[0]}
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Manage your {labels.plural.toLowerCase()}, saved hardware, and account security from your dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link to="/shop" className={buttonClass}>
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span>Browse Products</span>
          </Link>
          <Link to="/enquiry?request=product" className={secondaryClass}>
            <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            <span>Request a Product</span>
          </Link>
        </div>
      </section>

      {user && !user.emailVerified && (
        <section role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm text-warning-ink">
          <span>Confirm your email address to place orders and receive order updates.</span>
          <Link to="/verify-email" className={secondaryClass}>Confirm email</Link>
        </section>
      )}

      {/* Statistics Cards */}
      <section aria-label="Account statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Link
              key={stat.label}
              to={stat.to}
              className="group rounded-2xl border border-border/90 dark:border-border bg-surface dark:bg-surface p-4 shadow-xs hover:border-primary/60 hover:shadow-sm transition-all flex items-center gap-3.5"
            >
              <span className="w-10 h-10 rounded-xl bg-brand-tint dark:bg-primary/15 text-accent dark:text-primary flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xl sm:text-2xl font-bold font-sans text-main dark:text-main leading-none">
                  {stat.value}
                </p>
                <p className="text-xs text-muted mt-1 truncate group-hover:text-accent dark:group-hover:text-primary transition-colors">
                  {stat.label}
                </p>
              </div>
            </Link>
          );
        })}
      </section>

      {/* Recent Orders & Recent Requests */}
      <div className="grid gap-5 lg:grid-cols-2 items-start">
        {/* Recent Orders */}
        <section className={panelClass}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-bold text-main dark:text-main">
              Recent {labels.plural}
            </h2>
            <Link to="/account/orders" className={linkClass}>
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentOrders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border dark:border-border p-6 text-center">
              <p className="text-sm font-medium text-muted">
                Your first {labels.lower} will appear here.
              </p>
              <Link to="/shop" className={`${linkClass} mt-2`}>
                Browse Products
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {recentOrders.map((order) => (
                <Link
                  key={order.id}
                  to={`/account/orders/${encodeURIComponent(order.id)}`}
                  className="block rounded-xl border border-border/80 dark:border-border bg-surface-soft/40 dark:bg-surface-elevated/40 p-3.5 hover:border-primary/60 hover:bg-surface dark:hover:bg-surface-elevated transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-main dark:text-main truncate">
                        {order.items[0]?.name ?? `${labels.singular} #${order.id.slice(0, 8)}`}
                        {order.items.length > 1 ? ` +${order.items.length - 1} more` : ''}
                      </p>
                      <p className="text-[11px] text-muted font-mono mt-0.5 truncate">
                        #{order.id} · {formatDate(order.createdAt)}
                      </p>
                    </div>
                    <AccountStatus status={order.status} />
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="font-sans font-bold text-main dark:text-main price">
                      {formatPrice(order.totalMinor / 100)}
                    </span>
                    <span className="text-accent dark:text-primary font-semibold">
                      View {labels.lower} →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Recent Requests */}
        <section className={panelClass}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-bold text-main dark:text-main">
              Recent Requests
            </h2>
            <Link to="/account/requests" className={linkClass}>
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {requests.loading ? (
            <p className="text-xs text-muted py-4">Loading requests…</p>
          ) : requests.error ? (
            <AccountError message={requests.error} retry={requests.reload} />
          ) : recentRequests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border dark:border-border p-6 text-center">
              <p className="text-sm font-medium text-muted">
                No product requests yet.
              </p>
              <Link to="/enquiry?request=product" className={`${linkClass} mt-2`}>
                Request a Product
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {recentRequests.map((request) => (
                <div
                  key={request.id}
                  className="rounded-xl border border-border/80 dark:border-border bg-surface-soft/40 dark:bg-surface-elevated/40 p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted">
                      {formatDate(request.createdAt)}
                    </span>
                    <AccountStatus status={request.status} />
                  </div>
                  <p className="text-xs sm:text-sm text-main dark:text-main line-clamp-2">
                    {request.message}
                  </p>
                </div>
              ))}
            </div>
          )}

          <p className="mt-3 text-[11px] text-muted">
            Requests you send while signed in are listed here.
          </p>
        </section>
      </div>

      {/* Quick Actions */}
      <section className={panelClass}>
        <h2 className="text-sm font-bold text-main dark:text-main mb-3">Quick Actions</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Link to="/shop" className={secondaryClass}>
            <ShoppingBag className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
            <span>Browse Products</span>
          </Link>
          <Link to="/account/orders" className={secondaryClass}>
            <Package className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
            <span>View {labels.plural}</span>
          </Link>
          <Link to="/account/wishlist" className={secondaryClass}>
            <Heart className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
            <span>View Wishlist</span>
          </Link>
          <Link to="/enquiry?request=product" className={secondaryClass}>
            <MessageSquarePlus className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
            <span>Request a Product</span>
          </Link>
        </div>
      </section>
    </div>
  );
};
