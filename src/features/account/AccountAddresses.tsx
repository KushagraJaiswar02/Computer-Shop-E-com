import React from 'react';
import { useAddresses } from './hooks';
import { AccountError, AccountSkeleton, panelClass } from './AccountUi';

export const AccountAddresses: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const query = useAddresses();
  const Heading = embedded ? 'h2' : 'h1';
  const Subheading = embedded ? 'h3' : 'h2';
  if (query.loading) return <AccountSkeleton label="Loading addresses" />;
  if (query.error) return <AccountError message={query.error} retry={query.reload} />;
  return <section aria-label="Addresses" className="space-y-4">
    <Heading className={`${embedded ? 'text-xl' : 'text-2xl'} font-bold`}>Addresses</Heading>
    <p className="text-sm text-muted">Saved-address management is unavailable. Addresses previously saved in this browser are shown below and do not sync to your account or checkout.</p>
    {!query.data?.length && <div className={panelClass}><p>No local addresses saved.</p></div>}
    {query.data?.map(address => <article key={address.id} className={panelClass}>
      <div className="flex flex-wrap justify-between gap-2"><Subheading className="font-semibold">{address.fullName}</Subheading>{address.isDefault && <span className="text-xs font-semibold text-accent">Local default</span>}</div>
      <p className="mt-2 text-sm text-muted">{address.street}<br />{address.city}, {address.state} {address.postalCode}<br />{address.phone}</p>
    </article>)}
  </section>;
};
