import React from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Info, MessageSquarePlus } from 'lucide-react';
import { useProductRequests } from './hooks';
import {
  AccountError,
  AccountSkeleton,
  AccountStatus,
  buttonClass,
  EmptyAccountState,
  panelClass,
} from './AccountUi';
import { formatDate } from '../../lib/utils';

export const AccountRequests: React.FC = () => {
  const query = useProductRequests();

  if (query.loading) return <AccountSkeleton label="Loading product requests" />;
  if (query.error) return <AccountError message={query.error} retry={query.reload} />;

  if (!query.data?.length) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-main dark:text-main">My requests</h1>
            <p className="text-xs sm:text-sm text-muted mt-0.5">
              Track hardware enquiries and product availability requests saved in this browser.
            </p>
          </div>
          <Link to="/enquiry?request=product" className={buttonClass}>
            <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            <span>Request a product</span>
          </Link>
        </div>
        <EmptyAccountState
          icon={<MessageSquarePlus className="w-5 h-5" />}
          title="No demo product requests"
          description="Requests are stored only in this browser and are not sent to the shop."
          to="/enquiry?request=product"
          action="Open demo request"
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-main dark:text-main">
            My requests ({query.data.length})
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-0.5">
            Track hardware enquiries and product availability requests saved in this browser.
          </p>
        </div>
        <Link to="/enquiry?request=product" className={buttonClass}>
          <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
          <span>Request a product</span>
        </Link>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-xs text-warning-ink dark:border-warning/40 dark:bg-warning/10">
        <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          Demo requests are stored only in this browser&apos;s local storage and are not sent to a retailer.
        </p>
      </div>

      <div className="space-y-3.5">
        {query.data.map((request) => (
          <article key={request.id} className={panelClass}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/70 dark:border-border">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{formatDate(request.createdAt)}</span>
              </span>
              <AccountStatus status={request.status} />
            </div>

            <p className="mt-3 whitespace-pre-wrap text-sm text-main dark:text-main leading-relaxed">
              {request.message}
            </p>

            {request.isMock && (
              <p className="mt-3 text-[11px] text-muted">
                Local mock request · not sent to a retailer
              </p>
            )}
          </article>
        ))}
      </div>
    </div>
  );
};
