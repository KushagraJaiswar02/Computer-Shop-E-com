import React from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MessageSquarePlus } from 'lucide-react';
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
              Track the enquiries and product requests you have sent.
            </p>
          </div>
          <Link to="/enquiry?request=product" className={buttonClass}>
            <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            <span>Request a product</span>
          </Link>
        </div>
        <EmptyAccountState
          icon={<MessageSquarePlus className="w-5 h-5" />}
          title="No product requests"
          description="Requests you send while signed in appear here."
          to="/enquiry?request=product"
          action="Request a product"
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
            Track the enquiries and product requests you have sent.
          </p>
        </div>
        <Link to="/enquiry?request=product" className={buttonClass}>
          <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
          <span>Request a product</span>
        </Link>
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

            {request.productName && <p className="mt-3 text-xs font-semibold text-muted">About {request.productName}</p>}
            <p className="mt-3 whitespace-pre-wrap text-sm text-main dark:text-main leading-relaxed">
              {request.message}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
};
