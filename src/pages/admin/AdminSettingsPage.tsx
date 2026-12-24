import React, { useState } from 'react';
import { authorize, audit } from '../../services/admin/mockAdmin';
import { useStore } from '../../context/StoreContext';
import { AdminButton, AdminModal, Field, PageHeading, Panel, useAdminToast } from './AdminUi';

export const AdminSettingsPage: React.FC = () => {
  const { resetHomepageConfig, homepageConfig } = useStore();
  const toast = useAdminToast();
  const [reset, setReset] = useState<'homepage' | 'all' | 'reload' | 'clear' | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');

  const run = () => {
    if (confirmation !== 'RESET') return;
    try {
      const user = authorize('settings.write');
      if (reset === 'homepage') {
        resetHomepageConfig();
        audit(user, 'settings', 'homepage', 'reset', homepageConfig, null);
        setReset(null);
        toast('Homepage reset to its original layout.');
      } else if (reset === 'reload') {
        audit(user, 'settings', 'demo', 'reload', null, { source: 'deterministic-demo-generator' });
        localStorage.removeItem('compshop_demo_cleared');
        [
          'compshop_custom_products',
          'compshop_archived_products',
          'compshop_orders',
          'compshop_enquiries',
          'compshop_cart',
          'compshop_wishlist',
          'compshop_compare',
          'compshop_homepage_config_v3',
        ].forEach(key => localStorage.removeItem(key));
        window.location.reload();
      } else if (reset === 'clear') {
        audit(user, 'settings', 'demo', 'clear', { source: 'browser-demo-data' }, null);
        localStorage.setItem('compshop_demo_cleared', '1');
        [
          'compshop_custom_products',
          'compshop_archived_products',
          'compshop_orders',
          'compshop_enquiries',
          'compshop_cart',
          'compshop_wishlist',
          'compshop_compare',
          'compshop_homepage_config_v3',
          'compshop_admin_audit',
        ].forEach(key => localStorage.removeItem(key));
        window.location.reload();
      } else {
        audit(user, 'settings', 'demo', 'reset', {
          keys: ['products', 'archive', 'orders', 'enquiries', 'cart', 'wishlist', 'compare', 'homepage'],
        }, null);
        resetHomepageConfig();
        [
          'compshop_custom_products',
          'compshop_archived_products',
          'compshop_orders',
          'compshop_enquiries',
          'compshop_cart',
          'compshop_wishlist',
          'compshop_compare',
          'compshop_homepage_config_v3',
        ].forEach(key => localStorage.removeItem(key));
        window.location.reload();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not reset.');
    }
  };

  const start = (value: 'homepage' | 'all' | 'reload' | 'clear') => {
    setReset(value);
    setConfirmation('');
    setError('');
  };

  const modalTitle =
    reset === 'homepage'
      ? 'Reset homepage?'
      : reset === 'reload'
        ? 'Reload demo data?'
        : reset === 'clear'
          ? 'Clear all demo data?'
          : 'Reset demo data?';

  const modalCopy =
    reset === 'homepage'
      ? 'This replaces your homepage changes with the original layout.'
      : reset === 'clear'
        ? 'This removes browser-stored demo data. You can reload it later from this page.'
        : 'This clears your shop edits in this browser and reloads deterministic demo data.';

  return (
    <div className="au-stack">
      <PageHeading
        title="Store settings"
        description="Manage browser-stored storefront preferences and demo workspace resets. Server database records are never affected."
      />

      <div className="au-grid-2">
        <Panel
          title="Reset homepage"
          subtitle="Restore the original sections, banners, announcement bar and product selections."
        >
          <p className="au-muted" style={{ marginBottom: '16px' }}>
            Database products, inventory, and orders are kept untouched.
          </p>
          <AdminButton onClick={() => start('homepage')}>Reset homepage</AdminButton>
        </Panel>

        <Panel
          title="Browser demo data"
          subtitle="Reload deterministic preview data or clear local browser overrides."
        >
          <p className="au-muted" style={{ marginBottom: '16px' }}>
            Only affects local browser storage (`localStorage`); server records remain intact.
          </p>
          <div className="au-actions">
            <AdminButton onClick={() => start('reload')}>Reload demo data</AdminButton>
            <AdminButton onClick={() => start('all')}>Reset local edits</AdminButton>
            <AdminButton variant="danger" onClick={() => start('clear')}>
              Clear demo data
            </AdminButton>
          </div>
        </Panel>
      </div>

      {reset && (
        <AdminModal title={modalTitle} onClose={() => setReset(null)}>
          <div className="au-stack">
            <p>{modalCopy} This cannot be undone.</p>
            <Field label="Type RESET to confirm" error={error}>
              <input
                autoComplete="off"
                value={confirmation}
                onChange={event => setConfirmation(event.target.value)}
              />
            </Field>
            <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
              <AdminButton onClick={() => setReset(null)}>Keep my changes</AdminButton>
              <AdminButton variant="danger" disabled={confirmation !== 'RESET'} onClick={run}>
                Confirm
              </AdminButton>
            </div>
          </div>
        </AdminModal>
      )}
    </div>
  );
};
