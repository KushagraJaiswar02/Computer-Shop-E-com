import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Plus, Image, Tag, MessageSquare, Package, ShoppingBag, AlertTriangle } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatPrice, formatDate } from '../../lib/utils';
import { Badge, PageHeading, Panel } from './AdminUi';
import { useLoad } from '../../features/checkout/Orders';
export const AdminDashboardOverview: React.FC = () => {
  const { products, enquiries } = useStore();
  const { data: recent, error: ordersError } = useLoad<{total:number;orders:{id:string;totalMinor:number;createdAt:string;status:string;shippingAddress:{fullName:string}}[]}>('/api/admin/orders?limit=4&sort=date-desc');
  const { data: confirmed } = useLoad<{total:number}>('/api/admin/orders?limit=1&status=confirmed');
  const [period, setPeriod] = useState('all');
  const after = period === 'all' ? 0 : Date.now() - Number(period) * 86400000;
  const open = enquiries.filter(item => ['New', 'In Review'].includes(item.status));
  const { data: inventory, error: inventoryError } = useLoad<{total:number;products:{id:string;name:string;sku:string;stock:number}[]}>('/api/admin/products?stock=attention&sort=stock-asc&limit=5');
  const stock = inventory?.products ?? [];
  const recentOrders = recent?.orders ?? [];
  const recentEnquiries = [...enquiries].filter(e => new Date(e.createdAt).getTime() >= after).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  return <div className="au-stack"><PageHeading title="Your shop at a glance" description="A good place to start your day. See what needs doing and keep your shop moving." />
    <section><h2 className="mb-4">Needs your attention</h2><div className="au-grid-3">{[
      { title: 'Confirmed orders', count: confirmed?.total ?? '—', detail: 'Ready for processing', to: '/admin/orders?status=confirmed', Icon: ShoppingBag },
      { title: 'Open enquiries', count: open.length, detail: 'Customers waiting to hear from you', to: '/admin/enquiries?status=open', Icon: MessageSquare },
      { title: 'Low or out of stock', count: inventory?.total ?? '—', detail: inventoryError ? 'Inventory unavailable' : 'Products to check and restock', to: '/admin/inventory', Icon: AlertTriangle },
    ].map(card => <Link className="au-panel au-attention" key={card.title} to={card.to}><div className="au-actions justify-between"><card.Icon size={20} className="text-accent" /><ArrowUpRight size={17} className="au-muted" /></div><div className="au-stat">{card.count}</div><h3>{card.title}</h3><p className="mt-1">{card.detail}</p></Link>)}</div></section>
    <section><h2 className="mb-4">Quick actions</h2><div className="au-quick-actions">{[
      { label: 'Add product', to: '/admin/products?action=add', Icon: Plus }, { label: 'Change homepage banner', to: '/admin/banners', Icon: Image }, { label: 'Add a deal', to: '/admin/deals', Icon: Tag }, { label: 'View enquiries', to: '/admin/enquiries?status=open', Icon: MessageSquare },
    ].map(action => <Link key={action.to} className="au-button" to={action.to}><action.Icon size={16} />{action.label}</Link>)}</div></section>
    <section><div className="au-page-heading mb-4"><h2>Shop snapshot</h2><label className="au-actions text-xs au-muted">Show<select aria-label="Snapshot period" value={period} onChange={event => setPeriod(event.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="all">All time</option></select></label></div><div className="au-grid-4">{[
      { label: 'Orders', value: recent?.total ?? '—', hint: 'All-time order count' },
      { label: 'Revenue', value: '—', hint: 'Revenue reporting is not yet available' },
      { label: 'New customers', value: '—', hint: 'Signup dates are not recorded in this demo' },
      { label: 'Products live', value: products.length, hint: 'Current catalog · archived products excluded' },
    ].map(stat => <div key={stat.label} className="au-panel"><span className="au-muted text-xs">{stat.label}</span><div className="au-stat">{stat.value}</div><p className="au-muted text-xs">{stat.hint}</p></div>)}</div></section>
    <div className="au-grid-2"><Panel title="Recent orders">{ordersError && <p role="alert">Orders unavailable.</p>}{recentOrders.map(order => <Link className="au-activity" key={order.id} to={`/admin/orders?order=${order.id}`}><div><strong>{order.id}</strong><small>{order.shippingAddress.fullName}<br />{formatDate(order.createdAt)}</small></div><div className="text-right"><strong>{formatPrice(order.totalMinor / 100)}</strong><small>{order.status}</small></div></Link>)}{recent && !recentOrders.length && <p className="au-muted mb-4">No orders yet.</p>}<Link className="au-link inline-block mt-4 text-xs" to="/admin/orders">View all orders →</Link></Panel><Panel title="Recent enquiries">{recentEnquiries.length ? recentEnquiries.map(enquiry => <Link className="au-activity" key={enquiry.id} to={`/admin/enquiries?enquiry=${enquiry.id}`}><div><strong>{enquiry.customerName}</strong><small>{enquiry.enquiryType.replace(/_/g, ' ')}<br />{formatDate(enquiry.createdAt)}</small></div><Badge>{enquiry.status}</Badge></Link>) : <p className="au-muted mb-4">No enquiries in this period. Try a longer period.</p>}<Link className="au-link inline-block mt-4 text-xs" to="/admin/enquiries">View all enquiries →</Link></Panel></div>
    <Panel title="Stock to keep an eye on">{stock.map(product => <Link className="au-activity" key={product.id} to={`/admin/inventory/${encodeURIComponent(product.id)}`}><div><strong>{product.name}</strong><small>Stock code: {product.sku}</small></div><Badge>{product.stock} units</Badge></Link>)}{inventoryError && <p role="alert">Inventory unavailable.</p>}{inventory && !stock.length && <p className="au-muted">No low-stock products.</p>}{!inventory && !inventoryError && <p>Loading inventory…</p>}<Link className="au-link inline-block mt-4 text-xs" to="/admin/inventory">Review stock →</Link></Panel>
  </div>;
};
