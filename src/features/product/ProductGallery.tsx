import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { ProductImage } from '../../components/common/ProductImage';
import { useModalFocus } from '../../hooks/useModalFocus';

interface ProductGalleryProps {
  images: string[];
  alts?: string[];
  name: string;
  discountPercent?: number;
}

export const ProductGallery: React.FC<ProductGalleryProps> = ({
  images,
  alts,
  name,
  discountPercent,
}) => {
  const validImages = useMemo(
    () => images.map((src) => src.trim()).filter(Boolean),
    [images]
  );
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedIndex(0);
    setIsLightboxOpen(false);
    setIsZoomed(false);
  }, [validImages.length]);

  const safeIndex = validImages.length > 0 ? Math.min(selectedIndex, validImages.length - 1) : 0;
  const activeImage = validImages[safeIndex];
  const hasMultiple = validImages.length > 1;

  const goPrev = () => {
    if (!hasMultiple) return;
    setSelectedIndex((prev) => (prev - 1 + validImages.length) % validImages.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    setSelectedIndex((prev) => (prev + 1) % validImages.length);
  };

  useModalFocus(
    modalRef,
    () => {
      setIsLightboxOpen(false);
      setIsZoomed(false);
    },
    isLightboxOpen
  );

  useEffect(() => {
    if (!isLightboxOpen || !hasMultiple) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex flex-col gap-3">
      {/* Main Image Frame */}
      <div
        className="group relative aspect-[4/3] max-h-[460px] w-full rounded-2xl bg-surface dark:bg-surface border border-border/90 dark:border-border flex items-center justify-center p-4 sm:p-6 overflow-hidden shadow-xs"
        onKeyDown={(e) => {
          if (!hasMultiple) return;
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            goPrev();
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            goNext();
          }
        }}
      >
        {discountPercent && discountPercent > 0 ? (
          <span className="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-md text-xs font-sans font-bold bg-discount-badge text-overlay shadow-xs">
            -{discountPercent}% OFF
          </span>
        ) : null}

        {activeImage && (
          <button
            type="button"
            onClick={() => setIsLightboxOpen(true)}
            aria-label="View larger product image"
            className="absolute top-3 right-3 z-10 h-9 w-9 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-main dark:text-main flex items-center justify-center shadow-xs opacity-80 group-hover:opacity-100 hover:border-primary/70 hover:text-accent transition-all"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        )}

        {activeImage ? (
          <button
            type="button"
            onClick={() => setIsLightboxOpen(true)}
            aria-label={`Zoom ${name}`}
            className="w-full h-full flex items-center justify-center cursor-zoom-in focus-visible:outline-none"
          >
            <ProductImage
              src={activeImage}
              alt={alts?.[safeIndex] || (hasMultiple ? `${name} — view ${safeIndex + 1} of ${validImages.length}` : name)}
              className="max-h-full max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
            />
          </button>
        ) : (
          <span className="text-sm text-muted dark:text-muted">Image unavailable</span>
        )}

        {/* Previous / Next Navigation Arrows */}
        {hasMultiple && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous image"
              className="absolute left-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-main dark:text-main flex items-center justify-center shadow-sm hover:border-primary/70 hover:text-accent transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next image"
              className="absolute right-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-main dark:text-main flex items-center justify-center shadow-sm hover:border-primary/70 hover:text-accent transition-all"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="absolute bottom-3 right-3 z-10 px-2 py-0.5 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-[11px] font-sans font-semibold text-muted">
              {safeIndex + 1} / {validImages.length}
            </span>
          </>
        )}
      </div>

      {/* Thumbnails Strip (only when multiple images exist) */}
      {hasMultiple && (
        <div
          role="group"
          aria-label="Product image thumbnails"
          className="flex items-center gap-2.5 overflow-x-auto py-0.5"
        >
          {validImages.map((img, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={`${img}-${idx}`}
                type="button"
                onClick={() => setSelectedIndex(idx)}
                aria-pressed={isSelected}
                aria-label={`View image ${idx + 1} of ${validImages.length}`}
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-surface dark:bg-surface border p-1.5 flex items-center justify-center overflow-hidden transition-all shrink-0 ${
                  isSelected
                    ? 'border-primary ring-2 ring-primary/25 shadow-xs opacity-100'
                    : 'border-border dark:border-border opacity-70 hover:opacity-100 hover:border-control/60'
                }`}
              >
                <ProductImage
                  src={img}
                  alt={`${name} thumbnail ${idx + 1}`}
                  className="max-h-full max-w-full object-contain"
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Lightbox Overlay (portaled above sticky gallery & header) */}
      {isLightboxOpen && activeImage && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-overlay/80 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setIsLightboxOpen(false);
              setIsZoomed(false);
            }
          }}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={`${name} image preview`}
            tabIndex={-1}
            className="relative w-full max-w-4xl rounded-2xl bg-surface dark:bg-surface border border-border dark:border-border shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Lightbox Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border dark:border-border">
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-xs sm:text-sm font-semibold text-main dark:text-main truncate">
                  {name}
                </span>
                {hasMultiple && (
                  <span className="shrink-0 text-xs text-muted font-sans">
                    ({safeIndex + 1} of {validImages.length})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsZoomed((z) => !z)}
                  aria-label={isZoomed ? 'Zoom out' : 'Zoom in'}
                  className="h-9 px-2.5 rounded-lg border border-border dark:border-border bg-surface-soft/70 dark:bg-surface-elevated text-xs font-medium text-main inline-flex items-center gap-1.5 hover:border-primary/60"
                >
                  {isZoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                  <span className="hidden sm:inline">{isZoomed ? 'Reset zoom' : 'Zoom'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsLightboxOpen(false);
                    setIsZoomed(false);
                  }}
                  aria-label="Close image preview"
                  className="h-9 w-9 rounded-lg border border-border dark:border-border bg-surface-soft/70 dark:bg-surface-elevated text-main flex items-center justify-center hover:border-primary/60"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Lightbox Image Stage */}
            <div className="relative flex-1 min-h-[300px] sm:min-h-[420px] bg-surface dark:bg-surface flex items-center justify-center p-4 sm:p-8 overflow-auto">
              <button
                type="button"
                onClick={() => setIsZoomed((z) => !z)}
                aria-label={isZoomed ? 'Zoom out image' : 'Zoom in image'}
                className={`flex items-center justify-center transition-transform duration-200 focus-visible:outline-none ${
                  isZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'
                }`}
              >
                <ProductImage
                  src={activeImage}
                  alt={name}
                  className="max-h-[65vh] max-w-full object-contain"
                />
              </button>

              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous image"
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-main flex items-center justify-center shadow-md hover:border-primary/70 hover:text-accent"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next image"
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-10 w-10 rounded-full bg-surface/90 dark:bg-surface-elevated/90 border border-border dark:border-border text-main flex items-center justify-center shadow-md hover:border-primary/70 hover:text-accent"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Lightbox Thumbnails */}
            {hasMultiple && (
              <div className="flex items-center justify-center gap-2 px-4 py-3 border-t border-border dark:border-border bg-surface-soft/50 dark:bg-surface-elevated/40 overflow-x-auto">
                {validImages.map((img, idx) => (
                  <button
                    key={`lb-${img}-${idx}`}
                    type="button"
                    onClick={() => setSelectedIndex(idx)}
                    aria-label={`Preview image ${idx + 1}`}
                    aria-pressed={idx === safeIndex}
                    className={`w-14 h-14 rounded-lg bg-surface dark:bg-surface border p-1 flex items-center justify-center shrink-0 transition-all ${
                      idx === safeIndex
                        ? 'border-primary ring-2 ring-primary/25 opacity-100'
                        : 'border-border opacity-65 hover:opacity-100'
                    }`}
                  >
                    <ProductImage src={img} alt={`${name} ${idx + 1}`} className="max-h-full max-w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
