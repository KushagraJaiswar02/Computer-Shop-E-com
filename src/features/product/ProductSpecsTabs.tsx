import React, { useId, useState } from 'react';
import { Product } from '../../types';

interface ProductSpecsTabsProps {
  product: Product;
}

export const ProductSpecsTabs: React.FC<ProductSpecsTabsProps> = ({ product }) => {
  const [activeTab, setActiveTab] = useState<'specs' | 'description'>('specs');
  const baseId = useId();

  // Group attributes by section
  const groupedAttributes: Record<string, typeof product.attributes> = Object.create(null);
  product.attributes.forEach((attr) => {
    const grp = attr.group || 'Technical Details';
    if (!groupedAttributes[grp]) groupedAttributes[grp] = [];
    groupedAttributes[grp].push(attr);
  });

  const summaryItems = [
    { label: 'Brand', value: product.brandName },
    { label: 'Category', value: product.subcategoryName ? `${product.categoryName} · ${product.subcategoryName}` : product.categoryName },
    { label: 'SKU', value: product.sku },
    ...(product.series?.trim() ? [{ label: 'Series', value: product.series.trim() }] : []),
    ...(product.warrantyMonths > 0 ? [{ label: 'Warranty', value: `${product.warrantyMonths} months` }] : []),
  ];

  return (
    <section
      aria-label="Product details"
      className="bg-surface dark:bg-surface rounded-2xl border border-border dark:border-border shadow-xs overflow-hidden mb-10"
    >
      {/* Tab Navigation */}
      <div
        role="tablist"
        aria-label="Product information tabs"
        className="flex items-center gap-1 px-4 sm:px-6 pt-3 border-b border-border dark:border-border bg-surface-soft/50 dark:bg-surface/60"
      >
        <button
          id={`${baseId}-tab-specs`}
          role="tab"
          type="button"
          aria-selected={activeTab === 'specs'}
          aria-controls={`${baseId}-panel-specs`}
          onClick={() => setActiveTab('specs')}
          className={`py-2.5 px-4 text-xs sm:text-sm font-semibold border-b-2 transition-colors rounded-t-lg ${
            activeTab === 'specs'
              ? 'border-primary text-accent dark:text-primary bg-surface dark:bg-surface'
              : 'border-transparent text-muted hover:text-main dark:hover:text-main'
          }`}
        >
          Technical Specifications ({product.attributes.length})
        </button>
        <button
          id={`${baseId}-tab-description`}
          role="tab"
          type="button"
          aria-selected={activeTab === 'description'}
          aria-controls={`${baseId}-panel-description`}
          onClick={() => setActiveTab('description')}
          className={`py-2.5 px-4 text-xs sm:text-sm font-semibold border-b-2 transition-colors rounded-t-lg ${
            activeTab === 'description'
              ? 'border-primary text-accent dark:text-primary bg-surface dark:bg-surface'
              : 'border-transparent text-muted hover:text-main dark:hover:text-main'
          }`}
        >
          Product Overview
        </button>
      </div>

      <div className="p-4 sm:p-6">
        {/* Technical Specifications Tab */}
        {activeTab === 'specs' && (
          <div
            id={`${baseId}-panel-specs`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-specs`}
            className="space-y-6"
          >
            {product.attributes.length === 0 ? (
              <p className="text-xs sm:text-sm text-muted">No specifications available for this product.</p>
            ) : (
              Object.entries(groupedAttributes).map(([groupName, attrs]) => (
                <div key={groupName} className="space-y-2">
                  <h3 className="text-[11px] font-sans font-bold uppercase tracking-wider text-muted">
                    {groupName}
                  </h3>
                  <div className="rounded-xl border border-border dark:border-border overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                      <tbody className="divide-y divide-border dark:divide-border">
                        {attrs.map((attr, i) => (
                          <tr
                            key={`${attr.name}-${i}`}
                            className="flex flex-col sm:table-row odd:bg-surface even:bg-surface-soft/45 dark:odd:bg-surface dark:even:bg-surface-elevated/35"
                          >
                            <th
                              scope="row"
                              className="sm:w-1/3 px-3.5 pt-2.5 pb-0.5 sm:py-2.5 font-medium text-muted dark:text-muted text-xs align-top"
                            >
                              {attr.name}
                            </th>
                            <td className="sm:w-2/3 px-3.5 pt-0.5 pb-2.5 sm:py-2.5 font-semibold text-main dark:text-main break-words">
                              {attr.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Product Overview Tab */}
        {activeTab === 'description' && (
          <div
            id={`${baseId}-panel-description`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-description`}
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          >
            <div className="lg:col-span-8 space-y-3 text-xs sm:text-sm text-main dark:text-main leading-relaxed">
              {product.description?.trim() ? (
                <p className="whitespace-pre-line">{product.description}</p>
              ) : product.shortDescription?.trim() ? (
                <p>{product.shortDescription}</p>
              ) : (
                <p className="text-muted">
                  Detailed editorial overview is not available for {product.name}. Refer to the product summary and technical specifications for verified hardware details.
                </p>
              )}
            </div>

            <aside
              aria-label="Product summary"
              className="lg:col-span-4 rounded-xl border border-border dark:border-border bg-surface-soft/50 dark:bg-surface-elevated/40 p-4 space-y-2.5"
            >
              <h3 className="text-[11px] font-sans font-bold uppercase tracking-wider text-muted">
                Product Summary
              </h3>
              <dl className="divide-y divide-border/70 dark:divide-border text-xs">
                {summaryItems.map((item) => (
                  <div key={item.label} className="py-2 first:pt-0 last:pb-0 flex items-baseline justify-between gap-3">
                    <dt className="text-muted shrink-0">{item.label}</dt>
                    <dd className="font-semibold text-main dark:text-main text-right break-words">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </aside>
          </div>
        )}
      </div>
    </section>
  );
};
