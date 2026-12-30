import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  CreditCard,
  Info,
  MapPin,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { validateAddress } from '../../services/account/validation';
import { useAuth } from '../account/useAuth';
import { useCart } from '../cart/useCart';
import { amount, message, useLoad, type Item, type Order } from './Orders';
import { ProductImage } from '../../components/common/ProductImage';
import { isOperationId, pay, paymentOperation, PaymentVerificationError, type CheckoutOptions } from './razorpay';

type Preview = {
  paymentEnabled: boolean;
  paymentMode?: 'test' | 'live';
  emailVerified: boolean;
  items: Item[];
  issues: { productId: string; reason: string }[];
  changedPrices: string[];
  totalMinor: number;
  quoteFingerprint: string;
  canCheckout: boolean;
};

const fields = {
  fullName: 'Full name',
  street: 'Street address',
  postalCode: 'Pincode (Postal code)',
  phone: 'Phone number',
  city: 'City',
  state: 'State',
};
type Address = Record<keyof typeof fields, string>;
type Submission = {
  shippingAddress: Address;
  paymentMethod: 'online';
  quoteFingerprint: string;
  checkoutRequestId: string;
};
const emptyAddress: Address = { fullName: '', street: '', city: '', state: '', postalCode: '', phone: '' };
const lengths = { fullName: 80, street: 240, city: 100, state: 100, postalCode: 12, phone: 32 };

function readDraft(key: string): { pending: Submission | null; malformed?: boolean; storageError?: string } {
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(key);
  } catch {
    return {
      pending: null,
      storageError:
        'This browser is blocking checkout storage. Enable storage and reload this tab before placing an order.',
    };
  }
  if (raw === null) return { pending: null };
  try {
    const value: Partial<Submission> | null = JSON.parse(raw);
    const address = value?.shippingAddress;
    if (
      value &&
      isOperationId(value.checkoutRequestId) &&
      value.paymentMethod === 'online' &&
      typeof value.quoteFingerprint === 'string' &&
      /^[a-f0-9]{64}$/.test(value.quoteFingerprint) &&
      address &&
      Object.keys(address).length === Object.keys(fields).length &&
      (Object.keys(fields) as (keyof Address)[]).every(
        (field) => typeof address[field] === 'string' && address[field].length <= lengths[field]
      ) &&
      !Object.keys(validateAddress({ ...address, isDefault: false })).length
    ) {
      return {
        pending: {
          checkoutRequestId: value.checkoutRequestId,
          quoteFingerprint: value.quoteFingerprint,
          paymentMethod: 'online',
          shippingAddress: address,
        },
      };
    }
  } catch {
    /* An unreadable draft requires explicit review before removal. */
  }
  return { pending: null, malformed: true };
}

export function CheckoutPage() {
  const owner = useAuth().user!.id;
  return <CheckoutForm key={owner} owner={owner} />;
}

function CheckoutForm({ owner }: { owner: string }) {
  const storageKey = 'compshop.checkout.' + owner;
  const [recovery, setRecovery] = useState(() => readDraft(storageKey));
  const { pending, malformed, storageError } = recovery;
  const [address, setAddress] = useState<Address>(pending?.shippingAddress ?? emptyAddress);
  const [pincodeLookup, setPincodeLookup] = useState<{ status: 'idle' | 'loading' | 'success' | 'error'; note: string }>({
    status: 'idle',
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  const lastFetchedPincode = useRef('');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (pending) return;
    const digits = address.postalCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      lastFetchedPincode.current = '';
      setPincodeLookup({ status: 'idle', note: '' });
      return;
    }
    if (lastFetchedPincode.current === digits) return;
    const controller = new AbortController();
    setPincodeLookup({ status: 'loading', note: 'Looking up city and state…' });
    fetch(`https://api.postalpincode.in/pincode/${encodeURIComponent(digits)}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Lookup failed');
        const payload = (await res.json()) as Array<{
          Status?: string;
          PostOffice?: Array<{ District?: string; Block?: string; Name?: string; State?: string }>;
        }>;
        const entry = payload?.[0];
        const office = entry?.Status === 'Success' ? entry.PostOffice?.[0] : undefined;
        if (!office || (!office.State && !office.District)) {
          throw new Error('Pincode not found');
        }
        if (!mounted.current || controller.signal.aborted) return;
        const fetchedCity = (office.District || office.Block || office.Name || '').trim();
        const fetchedState = (office.State || '').trim();
        lastFetchedPincode.current = digits;
        setAddress((current) => ({
          ...current,
          city: fetchedCity || current.city,
          state: fetchedState || current.state,
        }));
        setPincodeLookup({
          status: 'success',
          note: `Auto-filled: ${[fetchedCity, fetchedState].filter(Boolean).join(', ')}`,
        });
      })
      .catch(() => {
        if (!mounted.current || controller.signal.aborted) return;
        setPincodeLookup({
          status: 'error',
          note: 'Could not auto-fill for this pincode. Please enter city and state manually.',
        });
      });
    return () => controller.abort();
  }, [address.postalCode, pending]);

  const review = useLoad<Preview>('/api/checkout/preview');
  const quote = review.data;
  const navigate = useNavigate();
  const cart = useCart();

  function clearDraft() {
    try {
      sessionStorage.removeItem(storageKey);
      setRecovery({ pending: null });
      return true;
    } catch {
      setRecovery((current) => ({
        ...current,
        storageError:
          'The saved checkout could not be cleared. Enable browser storage and check order history before placing another order.',
      }));
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current || malformed || storageError || (!pending && !quote?.canCheckout)) return;
    const invalid = Object.values(validateAddress({ ...address, isDefault: false }))[0];
    if (invalid) {
      setError(invalid);
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    const body =
      pending ?? {
        shippingAddress: address,
        paymentMethod: 'online' as const,
        quoteFingerprint: quote!.quoteFingerprint,
        checkoutRequestId: crypto.randomUUID(),
      };
    try {
      if (!pending) {
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(body));
        } catch {
          setRecovery({
            pending: null,
            storageError:
              'This tab could not save the checkout for recovery. No order request was sent. Free browser storage or enable it, then reload.',
          });
          return;
        }
        setRecovery({ pending: body });
      }
      const { order, payment } = await api<{ order: Order; payment?: CheckoutOptions | null }>(
        '/api/checkout',
        'POST',
        body,
        AbortSignal.timeout(25000)
      );
      let notice = '';
      let verificationPending = false;
      let storageWarning = '';
      try {
        if (order.status === 'awaiting_payment' && payment !== undefined)
          paymentOperation(order.id, body.checkoutRequestId);
        if (!clearDraft())
          storageWarning =
            'Your order is saved. This tab could not clear the old checkout draft. Use this order or order history to continue.';
      } catch {
        storageWarning =
          'Your order is saved, but this tab could not save the payment reference. Keep this tab open and use this order to continue. The original checkout draft was kept for recovery.';
      }
      if (mounted.current && payment && !pending && !storageWarning) {
        try {
          await pay(order.id, payment);
        } catch (e) {
          notice = message(e);
          verificationPending = e instanceof PaymentVerificationError;
        }
      } else if (pending && payment)
        notice = 'Your order was recovered. Review its status here before opening payment.';
      else if (payment === null)
        notice =
          'Your order is saved. Payment setup is unresolved. Refresh this order or retry here in the original tab.';
      if (mounted.current) {
        cart.refresh();
        navigate('/order-confirmation/' + order.id, {
          replace: true,
          state: {
            notice,
            verificationPending,
            storageWarning,
            setupUnresolved: payment === null,
          },
        });
      }
    } catch (e) {
      if (!mounted.current) return;
      if (
        e instanceof ApiError &&
        e.status === 409 &&
        [
          'Cart is empty or contains unavailable quantities.',
          'Cart or price changed. Review the new quote.',
          'Cart changed. Review the new quote.',
          'Stock or price changed. Review your cart.',
        ].includes(e.message)
      ) {
        clearDraft();
        review.reload();
        cart.refresh();
        setError(e.message);
      } else if (e instanceof ApiError && !pending && [400, 403, 429].includes(e.status)) {
        // A first attempt that was refused created nothing, so there is no order to recover.
        clearDraft();
        if (e.status === 403) review.reload();
        setError(e.message);
      } else if (e instanceof ApiError && e.status === 409) {
        review.reload();
        setError(
          e.message +
            ' Check your order history before placing another order. This tab kept your checkout reference.'
        );
      } else {
        setError(
          message(e) +
            ' The order outcome is unknown. Check order history or retry this saved checkout in this tab.'
        );
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface-soft/70 dark:bg-background py-6 sm:py-8">
      <form onSubmit={submit} className="shop-container space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border dark:border-border">
          <div>
            <Link
              to="/cart"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-accent dark:hover:text-primary mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to cart</span>
            </Link>
            <h1 className="text-2xl sm:text-3xl font-bold text-main dark:text-main">Checkout</h1>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-border bg-surface dark:bg-surface px-3.5 py-2 text-xs text-muted shadow-xs">
            <Info className="w-4 h-4 text-accent dark:text-primary shrink-0" aria-hidden="true" />
            <span>
              Already submitted or closed the checkout tab?{' '}
              <Link className="font-semibold text-accent dark:text-primary underline" to="/account/orders">
                Check order history
              </Link>{' '}
              before placing another order.
            </span>
          </div>
        </div>

        {/* Status & Error Banners */}
        {storageError && (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs sm:text-sm text-danger-ink font-medium">
            {storageError}
          </div>
        )}

        {malformed && (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs sm:text-sm text-danger-ink space-y-2">
            <p className="font-medium">
              This tab has an unreadable saved checkout. Check order history for an existing order before clearing the draft.
            </p>
            <button
              type="button"
              disabled={!!storageError}
              onClick={clearDraft}
              className="rounded-lg border border-danger/40 bg-surface px-3 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger/10"
            >
              Clear unreadable draft after checking orders
            </button>
          </div>
        )}

        {(error || review.error) && (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-xs sm:text-sm text-danger-ink flex flex-wrap items-center justify-between gap-3">
            <span className="font-medium">{error || review.error}</span>
            <button
              type="button"
              onClick={review.reload}
              className="rounded-lg border border-danger/40 bg-surface px-3 py-1.5 text-xs font-semibold text-danger-ink hover:bg-danger/10"
            >
              Refresh review
            </button>
          </div>
        )}

        {pending && (
          <div role="status" className="rounded-xl border border-primary/40 bg-brand-tint dark:bg-primary/15 p-4 text-xs sm:text-sm text-accent dark:text-primary font-medium">
            Your submission is saved in this tab. Retry it to retrieve the order or finish placing it.
          </div>
        )}

        {!quote && !review.error && (
          <div role="status" className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted">
            Loading checkout review…
          </div>
        )}

        {/* Two-Column Checkout Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column: Delivery Information + Payment */}
          <div className="lg:col-span-7 space-y-6">
            {!malformed && !pending && quote && !quote.emailVerified && (
              <section className="space-y-3 rounded-2xl border border-warning/50 bg-warning/10 p-5 text-sm text-warning-ink">
                <h2 className="text-base font-bold">Confirm your email first</h2>
                <p>We send order, delivery and refund updates to your email address, so it has to be confirmed before you order. Your cart is saved.</p>
                <Link to="/verify-email?returnTo=%2Fcheckout" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 font-bold text-on-primary hover:bg-primary-hover">Confirm email</Link>
              </section>
            )}
            {!malformed && (pending || quote?.canCheckout && quote.emailVerified) && (
              <>
                <section className="rounded-2xl border border-border/90 bg-surface dark:bg-surface p-5 sm:p-6 shadow-xs">
                  <fieldset disabled={busy || !!pending} className="space-y-4">
                    <legend className="flex items-center gap-2 text-base font-bold text-main dark:text-main pb-3 border-b border-border dark:border-border w-full">
                      <MapPin className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
                      <span>Delivery Information</span>
                    </legend>

                    <div className="grid gap-4 sm:grid-cols-2 pt-1">
                      {(Object.keys(fields) as (keyof Address)[]).map((key) => (
                        <label
                          key={key}
                          className={`block text-xs font-semibold text-main dark:text-main ${
                            key === 'fullName' || key === 'street' ? 'sm:col-span-2' : ''
                          }`}
                        >
                          <span className="mb-1.5 block">{fields[key]}</span>
                          <input
                            className="block w-full h-11 rounded-xl border border-border dark:border-border bg-surface-soft/60 dark:bg-surface-elevated px-3.5 text-sm font-normal text-main dark:text-main focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                            required
                            // The notes under the PIN code are its description, not part of its name.
                            aria-label={key === 'postalCode' ? fields[key] : undefined}
                            aria-describedby={key === 'postalCode' ? 'pincode-privacy' : undefined}
                            inputMode={key === 'postalCode' ? 'numeric' : key === 'phone' ? 'tel' : undefined}
                            placeholder={key === 'postalCode' ? 'e.g. 560001' : undefined}
                            value={address[key]}
                            maxLength={lengths[key]}
                            onChange={(e) => setAddress({ ...address, [key]: e.target.value })}
                          />
                          {key === 'postalCode' && (
                            <span id="pincode-privacy" className="mt-1 block text-[11px] font-normal text-muted">Your PIN code is sent to postalpincode.in to fill in city and state.</span>
                          )}
                          {key === 'postalCode' && pincodeLookup.note && (
                            <span
                              role={pincodeLookup.status === 'error' ? 'alert' : 'status'}
                              className={`mt-1 block text-[11px] font-medium ${
                                pincodeLookup.status === 'success'
                                  ? 'text-success-ink'
                                  : pincodeLookup.status === 'error'
                                    ? 'text-warning-ink'
                                    : 'text-muted'
                              }`}
                            >
                              {pincodeLookup.note}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </section>

                {/* Payment Section */}
                <section className="rounded-2xl border border-border/90 bg-surface dark:bg-surface p-5 sm:p-6 shadow-xs space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-border dark:border-border">
                    <CreditCard className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
                    <h2 className="text-base font-bold text-main dark:text-main">Payment</h2>
                  </div>

                  <div className="rounded-xl border border-primary/30 bg-brand-tint/60 dark:bg-primary/10 p-4 space-y-2 text-xs sm:text-sm text-main dark:text-main">
                    {quote?.paymentEnabled ? (
                      <p className="font-medium">
                        {quote.paymentMode === 'test' ? <>Pay using <strong>Razorpay Test Mode</strong>. No real money is charged.</> : <>Pay securely with <strong>Razorpay</strong>.</>}
                      </p>
                    ) : (
                      <p className="font-medium">
                        Online payment integration is not available yet. This will create a pending order and reserve items for 15 minutes. No payment will be collected.
                      </p>
                    )}
                    <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                      <Clock className="w-3.5 h-3.5 text-accent dark:text-primary shrink-0" aria-hidden="true" />
                      <span>Items in your order are reserved for 15 minutes while payment is completed.</span>
                    </p>
                  </div>

                  <button
                    disabled={busy || !!storageError}
                    className="w-full h-12 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-bold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {busy
                        ? 'Submitting…'
                        : pending
                          ? 'Retry checkout'
                          : quote?.paymentEnabled
                            ? 'Pay with Razorpay'
                            : 'Continue to payment setup'}
                    </span>
                  </button>
                </section>
              </>
            )}
          </div>

          {/* Right Column: Order Review */}
          {quote && !pending && (
            <aside className="lg:col-span-5 lg:sticky lg:top-24">
              <section className="rounded-2xl border border-border/90 bg-surface dark:bg-surface p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-border dark:border-border">
                  <ShoppingBag className="w-4 h-4 text-accent dark:text-primary" aria-hidden="true" />
                  <h2 className="text-base font-bold text-main dark:text-main">Order Review</h2>
                </div>

                {!quote.items.length && !quote.issues.length && (
                  <p className="text-xs sm:text-sm text-muted">Your cart is empty.</p>
                )}

                {quote.items.length > 0 && (
                  <ul className="divide-y divide-border/70 dark:divide-border">
                    {quote.items.map((i) => {
                      const cartMatch = cart.cart.find((c) => c.product.id === i.productId);
                      return (
                        <li key={i.productId} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                          <div className="h-12 w-12 shrink-0 rounded-lg border border-border/70 bg-surface-soft/70 p-1 flex items-center justify-center dark:border-border dark:bg-surface-elevated">
                            <ProductImage
                              src={cartMatch?.product.images[0]}
                              alt={i.name}
                              className="h-full w-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold text-main dark:text-main line-clamp-2">
                              {i.name}
                            </p>
                            <p className="text-[11px] text-muted mt-0.5">
                              Qty: {i.quantity} × {amount(i.unitPriceMinor)}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs sm:text-sm font-bold font-sans text-main dark:text-main price">
                            {amount(i.lineTotalMinor)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {quote.changedPrices.length > 0 && (
                  <p role="status" className="rounded-lg bg-warning/10 border border-warning/40 px-3 py-2 text-xs text-warning-ink">
                    Prices changed since you added items. Review the current total below.
                  </p>
                )}

                {quote.issues.map((i) => (
                  <p
                    role="alert"
                    key={i.productId}
                    className="rounded-lg bg-danger/10 border border-danger/40 px-3 py-2 text-xs text-danger-ink flex items-center gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {cart.cart.find((c) => c.product.id === i.productId)?.product.name ?? i.productId} · {i.reason === 'insufficient_stock' ? 'Insufficient stock' : 'Unavailable'}
                    </span>
                  </p>
                ))}

                <div className="pt-3 border-t border-border dark:border-border flex items-baseline justify-between">
                  <span className="text-sm font-bold text-main dark:text-main">Total</span>
                  <strong className="text-xl font-bold font-sans text-main dark:text-main price">
                    {amount(quote.totalMinor)}
                  </strong>
                </div>
              </section>
            </aside>
          )}
        </div>
      </form>
    </div>
  );
}
