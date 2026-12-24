import React, { useId, useState } from 'react';
import { Eye, EyeOff, Inbox } from 'lucide-react';
import { Link } from 'react-router-dom';

export const panelClass =
  'account-panel rounded-2xl border border-border/90 bg-surface p-5 sm:p-6 shadow-xs dark:border-border dark:bg-surface';
export const buttonClass =
  'account-action inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-4 py-2 text-xs sm:text-sm font-semibold text-on-primary shadow-xs hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 transition-colors';
export const secondaryClass =
  'account-action inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-main shadow-xs hover:bg-surface-soft hover:border-control/60 disabled:opacity-50 dark:border-border dark:bg-surface-elevated dark:text-main dark:hover:bg-surface-soft transition-colors';
export const linkClass =
  'inline-flex min-h-10 items-center gap-1.5 text-xs sm:text-sm font-semibold text-accent hover:underline dark:text-primary';

export const AccountSkeleton: React.FC<{ label?: string }> = ({ label = 'Loading account' }) => (
  <div role="status" aria-busy="true" className={`${panelClass} space-y-4`}>
    <span className="sr-only">{label}</span>
    <div className="skeleton-block h-6 w-1/3" />
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="skeleton-block h-20 w-full" />
      <div className="skeleton-block h-20 w-full" />
    </div>
    <div className="skeleton-block h-24 w-full" />
  </div>
);

export const AccountError: React.FC<{ message: string; retry?: () => void }> = ({ message, retry }) => (
  <div role="alert" className={`${panelClass} space-y-3`}>
    <p className="text-sm text-danger-ink dark:text-danger-ink font-medium">{message}</p>
    {retry && (
      <button type="button" onClick={retry} className={secondaryClass}>
        Try again
      </button>
    )}
  </div>
);

export const EmptyAccountState: React.FC<{
  title: string;
  description: string;
  to: string;
  action: string;
  icon?: React.ReactNode;
}> = ({ title, description, to, action, icon }) => (
  <div className={`${panelClass} py-12 px-6 text-center flex flex-col items-center`}>
    <div className="w-12 h-12 rounded-2xl bg-surface-soft dark:bg-surface-elevated border border-border flex items-center justify-center text-muted mb-3">
      {icon ?? <Inbox className="w-5 h-5" />}
    </div>
    <h2 className="text-base sm:text-lg font-bold text-main dark:text-main">{title}</h2>
    <p className="mx-auto mt-1.5 max-w-md text-xs sm:text-sm text-muted dark:text-muted leading-relaxed">
      {description}
    </p>
    <Link to={to} className={`${buttonClass} mt-5`}>
      {action}
    </Link>
  </div>
);

export const FormMessage: React.FC<{ error?: string; success?: string }> = ({ error, success }) =>
  error ? (
    <p role="alert" className="text-xs sm:text-sm font-medium text-danger-ink dark:text-danger-ink">
      {error}
    </p>
  ) : success ? (
    <p role="status" className="text-xs sm:text-sm font-medium text-success-ink dark:text-success-ink">
      {success}
    </p>
  ) : null;

interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  error?: string;
  onChange(value: string): void;
}

export const AccountField: React.FC<FieldProps> = ({
  label,
  error,
  onChange,
  type = 'text',
  ...props
}) => {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const password = type === 'password';

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-main dark:text-main">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={id}
          type={password && visible ? 'text' : type}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`account-input w-full min-w-0 rounded-xl border bg-surface-soft/60 px-3.5 py-2.5 text-sm text-main dark:bg-surface-elevated dark:text-main focus:outline-none focus:border-primary focus:bg-surface transition-colors ${
            password ? 'pr-12' : ''
          } ${error ? 'border-danger' : 'border-border dark:border-border'}`}
        />
        {password && (
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-muted hover:text-main dark:text-main"
          >
            {visible ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
          </button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs font-medium text-danger-ink dark:text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
};

const statusColors: Record<string, string> = {
  Placed: 'bg-surface-soft text-main border-border dark:bg-surface-elevated dark:text-main',
  Confirmed: 'bg-brand-tint text-accent border-primary/40 dark:bg-primary/15 dark:text-primary',
  confirmed: 'bg-brand-tint text-accent border-primary/40 dark:bg-primary/15 dark:text-primary',
  processing: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  Processing: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  Shipped: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  shipped: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  Delivered: 'bg-success/10 text-success-ink border-success/40 dark:bg-success/15 dark:text-success-ink',
  delivered: 'bg-success/10 text-success-ink border-success/40 dark:bg-success/15 dark:text-success-ink',
  Cancelled: 'bg-danger/10 text-danger-ink border-danger/30 dark:bg-danger/15 dark:text-danger-ink',
  cancelled: 'bg-danger/10 text-danger-ink border-danger/30 dark:bg-danger/15 dark:text-danger-ink',
  expired: 'bg-danger/10 text-danger-ink border-danger/30 dark:bg-danger/15 dark:text-danger-ink',
  awaiting_payment: 'bg-warning/10 text-warning-ink border-warning/40 dark:bg-warning/15 dark:text-warning-ink',
  paid: 'bg-success/10 text-success-ink border-success/40 dark:bg-success/15 dark:text-success-ink',
  received: 'bg-brand-tint text-accent border-primary/40 dark:bg-primary/15 dark:text-primary',
  Received: 'bg-brand-tint text-accent border-primary/40 dark:bg-primary/15 dark:text-primary',
  dispatched: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  Dispatched: 'bg-info/10 text-info-ink border-info/30 dark:bg-info/15 dark:text-info-ink',
  Searching: 'bg-warning/10 text-warning-ink border-warning/40 dark:bg-warning/15 dark:text-warning-ink',
  Available: 'bg-success/10 text-success-ink border-success/40 dark:bg-success/15 dark:text-success-ink',
  Unavailable: 'bg-surface-soft text-main border-border dark:bg-surface-elevated dark:text-main',
};

export const AccountStatus: React.FC<{ status: string }> = ({ status }) => {
  const display = status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight ${
        statusColors[status] || statusColors.Placed
      }`}
    >
      {display}
    </span>
  );
};
