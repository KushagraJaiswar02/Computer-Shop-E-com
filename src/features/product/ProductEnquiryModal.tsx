import React, { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Product } from '../../types';
import { KeycapButton } from '../../components/common/KeycapButton';
import { useModalFocus } from '../../hooks/useModalFocus';
import { api, ApiError, NetworkError } from '../../services/api';
import { errorMessage, normalizeEmail, validPhone } from '../../services/account/validation';
import { useAuth } from '../account/useAuth';

const input = 'w-full px-3 py-2 rounded-lg bg-surface-soft dark:bg-surface-elevated border border-border text-main focus:outline-none focus:ring-1 focus:ring-focus aria-[invalid=true]:border-danger';

interface Props { isOpen: boolean; onClose: () => void; product: Product; }
export const ProductEnquiryModal: React.FC<Props> = ({ isOpen, ...props }) => isOpen ? <EnquiryDialog {...props} /> : null;

const EnquiryDialog: React.FC<Omit<Props, 'isOpen'>> = ({ onClose, product }) => {
  const { user } = useAuth(), id = useId();
  const [form, setForm] = useState({ name: user?.name ?? '', email: user?.email ?? '', phone: '', message: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({});
  const [state, setState] = useState<'editing' | 'sending' | 'sent'>('editing'), [failure, setFailure] = useState('');
  const root = useRef<HTMLDivElement>(null), mounted = useRef(true);
  // A retry after a lost reply carries the same reference, so the shop stores the question once.
  const attempt = useRef<{ content: string; requestId: string }>();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const close = () => { if (state !== 'sending') onClose(); };
  useModalFocus(root, close);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(current => ({ ...current, [key]: event.target.value })); setErrors(current => ({ ...current, [key]: undefined })); setFailure('');
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (state === 'sending') return;
    const body = { customerName: form.name.trim(), email: normalizeEmail(form.email), ...(form.phone.trim() && { phone: form.phone.trim() }),
      message: form.message.trim(), enquiryType: 'product_question', productId: product.id };
    const next: typeof errors = {
      ...(!body.customerName && { name: 'Enter your name.' }),
      ...(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) && { email: 'Enter a valid email address.' }),
      ...(body.phone && !validPhone(body.phone) && { phone: 'Enter a valid phone number, or leave it empty.' }),
      ...(!body.message && { message: 'Enter your question.' }),
    };
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) { root.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus(); return; }
    const content = JSON.stringify(body);
    if (attempt.current?.content !== content) attempt.current = { content, requestId: crypto.randomUUID() };
    setState('sending'); setFailure('');
    try {
      await api('/api/enquiries', 'POST', { ...body, requestId: attempt.current.requestId });
      if (mounted.current) setState('sent');
    } catch (error) {
      if (!mounted.current) return;
      setState('editing');
      setFailure(error instanceof NetworkError || error instanceof ApiError && error.status >= 500
        ? 'Your question could not be confirmed as sent. Try again: it will not be sent twice.' : errorMessage(error));
    }
  };
  const field = (key: keyof typeof form, label: string, control: React.ReactElement) => (
    <div>
      <label htmlFor={id + key} className="mb-1 block font-medium text-main">{label}</label>
      {React.cloneElement(control, { id: id + key, name: key, value: form[key], onChange: set(key), className: input, 'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? id + key + 'e' : undefined })}
      {errors[key] && <p id={id + key + 'e'} className="mt-1 font-medium text-danger-ink">{errors[key]}</p>}
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay/60 p-4 backdrop-blur-xs" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className="max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-surface p-5 shadow-xl sm:p-6">
        {state === 'sent' ? (
          <div role="status" className="space-y-3 py-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-success-ink" aria-hidden="true" />
            <h3 id={id} className="text-lg font-bold text-main">Question sent</h3>
            <p className="mx-auto max-w-sm text-xs text-muted">The shop has your question about <strong>{product.name}</strong> and will reply to {normalizeEmail(form.email)}.
              {user && <> You can follow it under <Link to="/account/requests" className="font-semibold text-accent underline">My requests</Link>.</>}</p>
            <KeycapButton variant="primary" onClick={onClose}>Done</KeycapButton>
          </div>
        ) : (
          <form noValidate onSubmit={submit} className="space-y-4" aria-busy={state === 'sending'}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id={id} className="text-base font-bold text-main">Ask about this product</h3>
                <p className="mt-0.5 text-xs text-muted">{product.name} (SKU: {product.sku})</p>
              </div>
              <button type="button" onClick={close} aria-label="Close" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted hover:text-main"><X className="h-5 w-5" aria-hidden="true" /></button>
            </div>
            <fieldset disabled={state === 'sending'} className="space-y-3 text-xs">
              {field('name', 'Your name', <input autoComplete="name" maxLength={80} required />)}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {field('email', 'Email address', <input type="email" autoComplete="email" maxLength={254} required />)}
                {field('phone', 'Phone number (optional)', <input type="tel" autoComplete="tel" maxLength={32} />)}
              </div>
              {field('message', 'Your question', <textarea rows={4} maxLength={2000} required placeholder="For example: will this card fit in my case, and is a 750 W power supply enough?" />)}
            </fieldset>
            {failure && <p role="alert" className="text-xs font-medium text-danger-ink">{failure}</p>}
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <KeycapButton type="button" variant="outline" onClick={close} disabled={state === 'sending'}>Cancel</KeycapButton>
              <KeycapButton type="submit" variant="primary" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send question'}</KeycapButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
