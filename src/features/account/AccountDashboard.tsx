import React from 'react';
import { Link } from 'react-router-dom';
import { accountLabels } from '../../config/account';
import { formatDate, formatPrice } from '../../lib/utils';
import { useLoad, type Order } from '../checkout/Orders';
import { useAuth } from './useAuth';
import { useProductRequests } from './hooks';
import { AccountError, AccountSkeleton, AccountStatus, linkClass, panelClass } from './AccountUi';

export const AccountDashboard: React.FC = () => {
  const { user } = useAuth(), orders = useLoad<{orders:Order[]}>('/api/orders?page=1&limit=1'), requests = useProductRequests(), labels = accountLabels();
  if (!orders.data && !orders.error) return <AccountSkeleton label="Loading dashboard" />;
  if (orders.error) return <AccountError message={orders.error} retry={orders.reload} />;
  const latest = orders.data?.orders[0], openRequests = requests.data?.filter(request => request.status === 'Received' || request.status === 'Searching').length || 0;
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold text-main dark:text-main">Hello, {user?.name.split(' ')[0]}</h1>
    <div className="grid gap-4 md:grid-cols-2"><section className={panelClass}><h2 className="text-sm font-bold">Latest {labels.lower}</h2>{latest ? <div className="mt-3 space-y-2"><p className="break-all font-sans text-sm">{latest.id}</p><p className="text-xs text-muted dark:text-muted">{formatDate(latest.createdAt)} · {formatPrice(latest.totalMinor / 100)}</p><AccountStatus status={latest.status} /><div><Link className={linkClass} to={`/account/orders/${encodeURIComponent(latest.id)}`}>View {labels.lower}</Link></div></div> : <div className="mt-3"><p className="text-sm text-muted dark:text-muted">Your first {labels.lower} will appear here.</p><Link to="/shop" className={linkClass}>Browse the shop</Link></div>}</section>
      <section className={panelClass}><h2 className="text-sm font-bold">Local demo product requests</h2>{requests.loading ? <p>Loading local requests…</p> : requests.error ? <AccountError message={requests.error} retry={requests.reload} /> : <p className="my-3 text-3xl font-bold font-sans text-accent dark:text-accent">{openRequests}</p>}<p className="text-xs text-muted dark:text-muted">These requests are stored in this browser and are not sent to the shop.</p><Link to="/account/requests" className={linkClass}>View demo requests</Link></section>
    </div>
    <section className={panelClass}><h2 className="mb-2 text-sm font-bold">Quick links</h2><div className="flex flex-wrap gap-x-6 gap-y-1"><Link to="/account/details" className={linkClass}>View account details</Link><Link to="/enquiry?request=product" className={linkClass}>Request a product</Link></div></section>
  </div>;
};
