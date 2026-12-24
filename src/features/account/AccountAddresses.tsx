import React from 'react';
import { Info, MapPin } from 'lucide-react';
import { useAddresses } from './hooks';
import { AccountError, AccountSkeleton, panelClass } from './AccountUi';

export const AccountAddresses: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const query = useAddresses();
  const Heading = embedded ? 'h2' : 'h1';
  const Subheading = embedded ? 'h3' : 'h2';

  if (query.loading) return <AccountSkeleton label="Loading addresses" />;
  if (query.error) return <AccountError message={query.error} retry={query.reload} />;

  return (
    <section aria-label="Addresses" className="space-y-4">
      <div>
        <Heading className={`${embedded ? 'text-xl' : 'text-2xl'} font-bold text-main dark:text-main`}>
          Addresses
        </Heading>
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-border bg-surface dark:bg-surface px-3.5 py-2.5 text-xs text-muted">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-accent dark:text-primary" aria-hidden="true" />
          <p>
            Saved-address management is unavailable. Addresses previously saved in this browser are shown below and do not sync to your account or checkout.
          </p>
        </div>
      </div>

      {!query.data?.length ? (
        <div className={`${panelClass} py-10 text-center flex flex-col items-center`}>
          <span className="w-11 h-11 rounded-2xl bg-surface-soft dark:bg-surface-elevated border border-border flex items-center justify-center text-muted mb-3">
            <MapPin className="w-5 h-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-main dark:text-main">No local addresses saved.</p>
          <p className="text-xs text-muted mt-1 max-w-sm">
            Shipping addresses are entered directly during checkout.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {query.data.map((address) => (
            <article key={address.id} className={panelClass}>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border/70 dark:border-border">
                <Subheading className="font-bold text-sm text-main dark:text-main inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-accent dark:text-primary shrink-0" aria-hidden="true" />
                  <span>{address.fullName}</span>
                </Subheading>
                {address.isDefault && (
                  <span className="rounded-full bg-brand-tint dark:bg-primary/15 border border-primary/40 px-2.5 py-0.5 text-[11px] font-semibold text-accent dark:text-primary">
                    Local default
                  </span>
                )}
              </div>
              <p className="mt-3 text-xs sm:text-sm text-muted leading-relaxed">
                {address.street}
                <br />
                {address.city}, {address.state} {address.postalCode}
                <br />
                {address.phone}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
