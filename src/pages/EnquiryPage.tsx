import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Edit3,
  IndianRupee,
  Info,
  Layers,
  Mail,
  PackageSearch,
  Phone,
  Send,
  UserRound,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../features/account/useAuth';
import { useProductRequestSubmission } from '../features/account/hooks';
import { KeycapButton } from '../components/common/KeycapButton';
import type { HardwareEnquiry } from '../types';

type EnquiryType = HardwareEnquiry['enquiryType'];

interface EnquiryOption {
  value: EnquiryType;
  title: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}

const ENQUIRY_OPTIONS: EnquiryOption[] = [
  {
    value: 'component_availability',
    title: 'Request a Specific Product',
    description: 'Check stock availability, lead times, or sourcing for a specific SKU or part.',
    icon: PackageSearch,
  },
  {
    value: 'bulk_procurement',
    title: 'Business Hardware Procurement',
    description: 'Multi-unit laptops, workstations, or component quotations for your team.',
    icon: Layers,
  },
];

const STEPS = [
  { number: 1, title: 'Contact Information' },
  { number: 2, title: 'Hardware Requirements' },
  { number: 3, title: 'Review & Submit' },
] as const;

type FieldErrors = Partial<
  Record<
    | 'customerName'
    | 'email'
    | 'phone'
    | 'message'
    | 'procurementProduct'
    | 'procurementQuantity'
    | 'procurementBrand'
    | 'procurementDeliveryTime',
    string
  >
>;

export const EnquiryPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { submit, busy, error } = useProductRequestSubmission();
  const { user } = useAuth();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [customerName, setCustomerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [enquiryType, setEnquiryType] = useState<EnquiryType>(() =>
    searchParams.get('request') === 'business' ? 'bulk_procurement' : 'component_availability'
  );
  const [targetBudget, setTargetBudget] = useState('');
  const [message, setMessage] = useState('');
  const [procurementProduct, setProcurementProduct] = useState('');
  const [procurementQuantity, setProcurementQuantity] = useState('');
  const [procurementBrand, setProcurementBrand] = useState('');
  const [procurementDeliveryTime, setProcurementDeliveryTime] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSubmitted, setIsSubmitted] = useState(false);

  useEffect(() => {
    if (!user) return;
    setCustomerName((current) => current || user.name);
    setEmail((current) => current || user.email);
  }, [user?.id, user?.name, user?.email]);

  const validateStep = (targetStep: 1 | 2): boolean => {
    const errors: FieldErrors = {};

    if (targetStep === 1) {
      if (!customerName.trim()) {
        errors.customerName = 'Please enter your full name.';
      }
      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        errors.email = 'Please enter your email address.';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        errors.email = 'Please enter a valid email address.';
      }
      if (!phone.trim()) {
        errors.phone = 'Please enter a contact phone number.';
      }
    }

    if (targetStep === 2) {
      if (enquiryType === 'bulk_procurement') {
        if (!procurementProduct.trim()) {
          errors.procurementProduct = 'Please enter the product.';
        }
        if (!procurementQuantity.trim()) {
          errors.procurementQuantity = 'Please enter the quantity.';
        }
        if (!procurementBrand.trim()) {
          errors.procurementBrand = 'Please enter the brand.';
        }
        if (!procurementDeliveryTime.trim()) {
          errors.procurementDeliveryTime = 'Please enter the expected delivery time.';
        }
      } else if (!message.trim()) {
        errors.message = 'Please describe your hardware objectives and model.';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleContinue = () => {
    if (step === 1 && validateStep(1)) {
      setStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (step === 2 && validateStep(2)) {
      setStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setFieldErrors({});
    if (step === 2) setStep(1);
    else if (step === 3) setStep(2);
  };

  const handleStepClick = (target: 1 | 2 | 3) => {
    if (target < step) {
      setFieldErrors({});
      setStep(target);
      return;
    }
    if (target === 2 && step === 1 && validateStep(1)) {
      setStep(2);
    } else if (target === 3 && step === 2 && validateStep(2)) {
      setStep(3);
    } else if (target === 3 && step === 1 && validateStep(1) && validateStep(2)) {
      setStep(3);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== 3) {
      handleContinue();
      return;
    }
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }

    const finalMessage =
      enquiryType === 'bulk_procurement'
        ? [
            `Product: ${procurementProduct.trim()}`,
            `Quantity: ${procurementQuantity.trim()}`,
            `Brand: ${procurementBrand.trim()}`,
            `Expected Delivery Time: ${procurementDeliveryTime.trim()}`,
          ].join('\n')
        : message.trim();

    try {
      await submit({
        customerName: customerName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        companyName: companyName.trim() || undefined,
        enquiryType,
        targetBudget: targetBudget.trim() || undefined,
        message: finalMessage,
      });
      setIsSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      /* The submission hook exposes the inline error. */
    }
  };

  const handleReset = () => {
    setIsSubmitted(false);
    setStep(1);
    setFieldErrors({});
    setTargetBudget('');
    setMessage('');
    setProcurementProduct('');
    setProcurementQuantity('');
    setProcurementBrand('');
    setProcurementDeliveryTime('');
  };

  const selectedOption = ENQUIRY_OPTIONS.find((opt) => opt.value === enquiryType) ?? ENQUIRY_OPTIONS[0];
  const SelectedIcon = selectedOption.icon;

  return (
    <div className="min-h-screen bg-surface-soft/70 dark:bg-surface/40 py-8 sm:py-12 transition-colors">
      <div className="shop-container">
        <div className="max-w-3xl mx-auto">
          {/* Page Header */}
          <div className="text-center mb-7 sm:mb-9">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-tint dark:bg-primary/15 border border-primary/30 text-xs font-sans font-semibold text-accent dark:text-primary mb-3">
              <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Systems Consultation &amp; Product Request</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold text-main dark:text-main tracking-tight">
              Custom Hardware &amp; Build Consultation
            </h1>
            <p className="text-xs sm:text-sm text-muted dark:text-muted mt-2.5 max-w-xl mx-auto leading-relaxed">
              Tell us what you are building or looking to source. Step through your contact details and hardware goals to prepare your consultation request.
            </p>
          </div>

          {/* Demo Privacy Notice */}
          <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-xs text-warning-ink dark:border-warning/40 dark:bg-warning/10 dark:text-warning-ink">
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              Demo only: submitted details stay in this browser&apos;s local storage and are not sent to a retailer. Do not enter sensitive information.
            </p>
          </div>

          {isSubmitted ? (
            <div className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-8 sm:p-12 shadow-sm text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-success/10 text-success-ink border border-success/50 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-main dark:text-main">
                Demo enquiry saved locally
              </h2>
              <p className="text-sm text-muted max-w-md mx-auto leading-relaxed">
                This example enquiry is stored only in this browser. It has not been sent to a retailer or support team.
              </p>
              <div className="pt-3">
                <KeycapButton variant="primary" onClick={handleReset}>
                  Submit Another Request
                </KeycapButton>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Progress Indicator */}
              <nav
                aria-label="Consultation steps"
                className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border px-4 py-4 sm:px-6 shadow-xs"
              >
                <ol className="grid grid-cols-3 gap-2 sm:gap-4">
                  {STEPS.map((item) => {
                    const isCurrent = step === item.number;
                    const isCompleted = step > item.number;
                    const canNavigate = item.number < step;

                    return (
                      <li key={item.number} className="relative flex flex-col sm:flex-row items-center gap-2 text-center sm:text-left">
                        <button
                          type="button"
                          onClick={() => handleStepClick(item.number)}
                          disabled={!canNavigate && !isCurrent}
                          aria-current={isCurrent ? 'step' : undefined}
                          className={`group flex flex-col sm:flex-row items-center gap-2 w-full rounded-xl p-1.5 transition-colors ${
                            canNavigate ? 'cursor-pointer hover:bg-surface-soft/70 dark:hover:bg-surface-elevated' : 'cursor-default'
                          }`}
                        >
                          <span
                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all ${
                              isCurrent
                                ? 'bg-primary text-on-primary ring-4 ring-primary/20 shadow-xs'
                                : isCompleted
                                  ? 'bg-success/15 text-success-ink border border-success/50'
                                  : 'bg-surface-soft dark:bg-surface-elevated text-muted border border-border dark:border-border'
                            }`}
                          >
                            {isCompleted ? <Check className="w-4 h-4" /> : item.number}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[10px] font-sans uppercase tracking-wider text-muted">
                              Step {item.number}
                            </span>
                            <span
                              className={`block text-xs font-semibold truncate ${
                                isCurrent
                                  ? 'text-main dark:text-main'
                                  : isCompleted
                                    ? 'text-accent dark:text-primary'
                                    : 'text-muted'
                              }`}
                            >
                              {item.title}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>

              {/* Multi-Step Form */}
              <form
                onSubmit={handleSubmit}
                noValidate
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && step < 3 && (e.target as HTMLElement).tagName === 'INPUT') {
                    e.preventDefault();
                    handleContinue();
                  }
                }}
                className="space-y-5"
              >
                {/* STEP 1: CONTACT INFORMATION */}
                {step === 1 && (
                  <section
                    aria-label="Contact Information"
                    className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-5 sm:p-8 shadow-sm space-y-6"
                  >
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-main dark:text-main">
                        Contact Information
                      </h2>
                      <p className="text-xs sm:text-sm text-muted mt-1">
                        Enter your details so our consultation summary knows who the request is for.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                      <div>
                        <label htmlFor="request-name" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                          Full Name <span className="text-danger-ink">*</span>
                        </label>
                        <div className="relative">
                          <UserRound className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            id="request-name"
                            value={customerName}
                            onChange={(e) => {
                              setCustomerName(e.target.value);
                              if (fieldErrors.customerName) setFieldErrors((prev) => ({ ...prev, customerName: undefined }));
                            }}
                            aria-invalid={Boolean(fieldErrors.customerName)}
                            placeholder="e.g. Rachel Chen"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                          />
                        </div>
                        {fieldErrors.customerName && (
                          <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                            {fieldErrors.customerName}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="request-email" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                          Email Address <span className="text-danger-ink">*</span>
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="email"
                            id="request-email"
                            value={email}
                            onChange={(e) => {
                              setEmail(e.target.value);
                              if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: undefined }));
                            }}
                            aria-invalid={Boolean(fieldErrors.email)}
                            placeholder="rachel@company.com"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                          />
                        </div>
                        {fieldErrors.email && (
                          <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                            {fieldErrors.email}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="request-phone" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                          Phone Number <span className="text-danger-ink">*</span>
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="tel"
                            id="request-phone"
                            value={phone}
                            onChange={(e) => {
                              setPhone(e.target.value);
                              if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                            }}
                            aria-invalid={Boolean(fieldErrors.phone)}
                            placeholder="+91 98765 43210"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors font-sans"
                          />
                        </div>
                        {fieldErrors.phone && (
                          <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                            {fieldErrors.phone}
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="request-company" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                          Company / Organization <span className="text-muted font-normal">(Optional)</span>
                        </label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            id="request-company"
                            value={companyName}
                            onChange={(e) => setCompanyName(e.target.value)}
                            placeholder="Creative Media Works"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* STEP 2: HARDWARE REQUIREMENTS */}
                {step === 2 && (
                  <div className="space-y-5">
                    {/* Enquiry Focus Selection Cards */}
                    <section
                      aria-label="Enquiry Focus"
                      className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-5 sm:p-8 shadow-sm space-y-4"
                    >
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-main dark:text-main">
                          What can we help you with?
                        </h2>
                        <p className="text-xs sm:text-sm text-muted mt-1">
                          Choose the consultation focus that best matches your request.
                        </p>
                      </div>

                      <div role="radiogroup" aria-label="Enquiry Focus" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {ENQUIRY_OPTIONS.map((option) => {
                          const Icon = option.icon;
                          const isSelected = enquiryType === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => setEnquiryType(option.value)}
                              className={`group text-left p-4 rounded-xl border transition-all duration-150 flex items-start gap-3 ${
                                isSelected
                                  ? 'border-primary bg-brand-tint dark:bg-primary/15 ring-2 ring-primary/20 shadow-sm'
                                  : 'border-border dark:border-border bg-surface-soft/40 dark:bg-surface-elevated/40 hover:border-primary/60 hover:bg-surface dark:hover:bg-surface-elevated hover:-translate-y-px hover:shadow-xs'
                              }`}
                            >
                              <span
                                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected
                                    ? 'bg-primary text-on-primary shadow-xs'
                                    : 'bg-surface dark:bg-surface border border-border text-accent dark:text-primary'
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`text-sm font-bold ${
                                      isSelected ? 'text-accent dark:text-primary' : 'text-main dark:text-main'
                                    }`}
                                  >
                                    {option.title}
                                  </span>
                                  {isSelected && (
                                    <CheckCircle2 className="w-4 h-4 text-accent dark:text-primary shrink-0" />
                                  )}
                                </div>
                                <p className="text-xs text-muted mt-1 leading-relaxed">
                                  {option.description}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Budget & Specific Requirements Card */}
                    <section
                      aria-label="Budget and Specifications"
                      className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-5 sm:p-8 shadow-sm space-y-5"
                    >
                      <div>
                        <label htmlFor="request-budget" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                          Target Hardware Budget <span className="text-muted font-normal">(Optional)</span>
                        </label>
                        <div className="relative max-w-sm">
                          <IndianRupee className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            id="request-budget"
                            value={targetBudget}
                            onChange={(e) => setTargetBudget(e.target.value)}
                            placeholder="e.g. ₹1,50,000 or Open"
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors font-sans"
                          />
                        </div>
                      </div>

                      {enquiryType === 'bulk_procurement' ? (
                        <div className="space-y-4">
                          <h3 className="text-xs font-semibold text-main dark:text-main">
                            Hardware Objectives &amp; Specific Requirements <span className="text-danger-ink">*</span>
                          </h3>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label htmlFor="procurement-product" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                                1. Product <span className="text-danger-ink">*</span>
                              </label>
                              <input
                                type="text"
                                id="procurement-product"
                                value={procurementProduct}
                                onChange={(e) => {
                                  setProcurementProduct(e.target.value);
                                  if (fieldErrors.procurementProduct) {
                                    setFieldErrors((prev) => ({ ...prev, procurementProduct: undefined }));
                                  }
                                }}
                                aria-invalid={Boolean(fieldErrors.procurementProduct)}
                                placeholder="e.g. Business Laptops, RTX Workstations"
                                className="w-full h-11 px-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                              />
                              {fieldErrors.procurementProduct && (
                                <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                                  {fieldErrors.procurementProduct}
                                </p>
                              )}
                            </div>

                            <div>
                              <label htmlFor="procurement-quantity" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                                2. Quantity <span className="text-danger-ink">*</span>
                              </label>
                              <input
                                type="text"
                                id="procurement-quantity"
                                value={procurementQuantity}
                                onChange={(e) => {
                                  setProcurementQuantity(e.target.value);
                                  if (fieldErrors.procurementQuantity) {
                                    setFieldErrors((prev) => ({ ...prev, procurementQuantity: undefined }));
                                  }
                                }}
                                aria-invalid={Boolean(fieldErrors.procurementQuantity)}
                                placeholder="e.g. 25 units"
                                className="w-full h-11 px-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                              />
                              {fieldErrors.procurementQuantity && (
                                <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                                  {fieldErrors.procurementQuantity}
                                </p>
                              )}
                            </div>

                            <div>
                              <label htmlFor="procurement-brand" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                                3. Brand <span className="text-danger-ink">*</span>
                              </label>
                              <input
                                type="text"
                                id="procurement-brand"
                                value={procurementBrand}
                                onChange={(e) => {
                                  setProcurementBrand(e.target.value);
                                  if (fieldErrors.procurementBrand) {
                                    setFieldErrors((prev) => ({ ...prev, procurementBrand: undefined }));
                                  }
                                }}
                                aria-invalid={Boolean(fieldErrors.procurementBrand)}
                                placeholder="e.g. Dell, Lenovo, ASUS"
                                className="w-full h-11 px-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                              />
                              {fieldErrors.procurementBrand && (
                                <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                                  {fieldErrors.procurementBrand}
                                </p>
                              )}
                            </div>

                            <div>
                              <label htmlFor="procurement-delivery" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                                4. Expected delivery time <span className="text-danger-ink">*</span>
                              </label>
                              <input
                                type="text"
                                id="procurement-delivery"
                                value={procurementDeliveryTime}
                                onChange={(e) => {
                                  setProcurementDeliveryTime(e.target.value);
                                  if (fieldErrors.procurementDeliveryTime) {
                                    setFieldErrors((prev) => ({ ...prev, procurementDeliveryTime: undefined }));
                                  }
                                }}
                                aria-invalid={Boolean(fieldErrors.procurementDeliveryTime)}
                                placeholder="e.g. Within 2 weeks"
                                className="w-full h-11 px-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                              />
                              {fieldErrors.procurementDeliveryTime && (
                                <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                                  {fieldErrors.procurementDeliveryTime}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label htmlFor="request-message" className="block text-xs font-semibold text-main dark:text-main mb-1.5">
                            Hardware Objectives &amp; Model <span className="text-danger-ink">*</span>
                          </label>
                          <textarea
                            rows={4}
                            id="request-message"
                            value={message}
                            onChange={(e) => {
                              setMessage(e.target.value);
                              if (fieldErrors.message) setFieldErrors((prev) => ({ ...prev, message: undefined }));
                            }}
                            aria-invalid={Boolean(fieldErrors.message)}
                            placeholder="Specify the product model, target SKU, preferred brands (ASUS ROG, MSI, Corsair), or specific requirements."
                            className="w-full p-3.5 rounded-xl bg-surface-soft/60 dark:bg-surface-elevated border border-border dark:border-border text-sm text-main dark:text-main placeholder:text-muted leading-relaxed focus:outline-none focus:border-primary focus:bg-surface transition-colors"
                          />
                          {fieldErrors.message && (
                            <p role="alert" className="mt-1.5 text-xs text-danger-ink font-medium">
                              {fieldErrors.message}
                            </p>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* STEP 3: REVIEW & SUBMIT */}
                {step === 3 && (
                  <section
                    aria-label="Review and Submit"
                    className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border p-5 sm:p-8 shadow-sm space-y-6"
                  >
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-main dark:text-main">
                        Review Your Consultation Request
                      </h2>
                      <p className="text-xs sm:text-sm text-muted mt-1">
                        Confirm your details below before saving your local demo request.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Contact Summary Card */}
                      <div className="rounded-xl border border-border dark:border-border bg-surface-soft/50 dark:bg-surface-elevated/40 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            Contact Information
                          </h3>
                          <button
                            type="button"
                            onClick={() => setStep(1)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-accent dark:text-primary hover:underline"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </div>
                        <dl className="space-y-2 text-xs">
                          <div>
                            <dt className="text-muted">Full Name</dt>
                            <dd className="font-semibold text-main dark:text-main">{customerName}</dd>
                          </div>
                          <div>
                            <dt className="text-muted">Email Address</dt>
                            <dd className="font-semibold text-main dark:text-main break-all">{email}</dd>
                          </div>
                          <div>
                            <dt className="text-muted">Phone Number</dt>
                            <dd className="font-semibold text-main dark:text-main">{phone}</dd>
                          </div>
                          {companyName.trim() && (
                            <div>
                              <dt className="text-muted">Company / Organization</dt>
                              <dd className="font-semibold text-main dark:text-main">{companyName}</dd>
                            </div>
                          )}
                        </dl>
                      </div>

                      {/* Hardware Requirements Summary Card */}
                      <div className="rounded-xl border border-border dark:border-border bg-surface-soft/50 dark:bg-surface-elevated/40 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
                            Hardware Requirements
                          </h3>
                          <button
                            type="button"
                            onClick={() => setStep(2)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-accent dark:text-primary hover:underline"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </div>
                        <dl className="space-y-2 text-xs">
                          <div>
                            <dt className="text-muted">Enquiry Focus</dt>
                            <dd className="mt-1 inline-flex items-center gap-1.5 font-semibold text-accent dark:text-primary">
                              <SelectedIcon className="w-3.5 h-3.5 shrink-0" />
                              <span>{selectedOption.title}</span>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted">Target Budget</dt>
                            <dd className="font-semibold text-main dark:text-main">
                              {targetBudget.trim() || 'Not specified'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted">
                              {enquiryType === 'bulk_procurement'
                                ? 'Objectives & Specific Requirements'
                                : 'Hardware Objectives & Model'}
                            </dt>
                            {enquiryType === 'bulk_procurement' ? (
                              <dd className="mt-1 space-y-1 text-main dark:text-main">
                                <p>
                                  <span className="text-muted">Product:</span>{' '}
                                  <span className="font-semibold">{procurementProduct}</span>
                                </p>
                                <p>
                                  <span className="text-muted">Quantity:</span>{' '}
                                  <span className="font-semibold">{procurementQuantity}</span>
                                </p>
                                <p>
                                  <span className="text-muted">Brand:</span>{' '}
                                  <span className="font-semibold">{procurementBrand}</span>
                                </p>
                                <p>
                                  <span className="text-muted">Expected delivery time:</span>{' '}
                                  <span className="font-semibold">{procurementDeliveryTime}</span>
                                </p>
                              </dd>
                            ) : (
                              <dd className="mt-0.5 text-main dark:text-main whitespace-pre-wrap leading-relaxed">
                                {message}
                              </dd>
                            )}
                          </div>
                        </dl>
                      </div>
                    </div>

                    {error && (
                      <p role="alert" className="text-sm text-danger-ink dark:text-danger-ink font-medium">
                        {error}
                      </p>
                    )}
                  </section>
                )}

                {/* Step Navigation Footer */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  {step > 1 ? (
                    <KeycapButton type="button" variant="secondary" onClick={handleBack} disabled={busy}>
                      <span className="inline-flex items-center gap-1.5">
                        <ArrowLeft className="w-4 h-4" />
                        <span>Back</span>
                      </span>
                    </KeycapButton>
                  ) : (
                    <span />
                  )}

                  {step < 3 ? (
                    <KeycapButton key="continue-btn" type="button" variant="primary" size="lg" onClick={handleContinue} className="font-bold">
                      <span className="inline-flex items-center gap-1.5">
                        <span>Continue</span>
                        <ArrowRight className="w-4 h-4" />
                      </span>
                    </KeycapButton>
                  ) : (
                    <KeycapButton key="submit-btn" type="submit" variant="primary" size="lg" disabled={busy} className="font-bold">
                      <span className="inline-flex items-center gap-2">
                        <Send className="w-4 h-4" />
                        <span>{busy ? 'Saving request…' : 'Submit Request'}</span>
                      </span>
                    </KeycapButton>
                  )}
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
