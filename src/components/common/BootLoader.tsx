import React from 'react';
import { Monitor } from 'lucide-react';
import { brandConfig } from '../../config/brand';

interface BootLoaderProps {
  label?: string;
  compact?: boolean;
}

const SEGMENTS = 12;

export const BootLoader: React.FC<BootLoaderProps> = ({
  label = 'Loading page…',
  compact = false,
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`w-full flex flex-col items-center justify-center px-4 text-center ${
        compact ? 'py-10' : 'min-h-[55vh] py-16'
      }`}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-sm space-y-4">
        {/* Monitor / System Header */}
        <div className="flex items-center justify-center gap-2.5">
          <span className="w-10 h-10 rounded-xl bg-brand-tint dark:bg-primary/15 border border-primary/40 text-accent dark:text-primary flex items-center justify-center">
            <Monitor className="w-5 h-5" aria-hidden="true" />
          </span>
          {!compact && (
            <div className="text-left">
              <p className="text-xs font-bold tracking-tight text-main leading-none">
                {brandConfig.shopName}
              </p>
              <p className="text-[10px] font-mono text-muted mt-1 uppercase tracking-wider">
                SYS_BOOT // v2.0
              </p>
            </div>
          )}
        </div>

        {/* Classic Segmented Computer Progress Bar */}
        <div
          className="rounded-lg border border-border bg-surface-soft dark:bg-surface-elevated p-2"
          aria-hidden="true"
        >
          <div className="grid grid-cols-12 gap-1">
            {Array.from({ length: SEGMENTS }).map((_, index) => (
              <span
                key={index}
                className="boot-bar-segment h-3.5 rounded-[3px] bg-primary"
                style={{ animationDelay: `${index * 90}ms` }}
              />
            ))}
          </div>
        </div>

        {/* Status Line with Blinking Terminal Cursor */}
        <p className="font-mono text-xs text-muted flex items-center justify-center gap-1">
          <span className="text-accent dark:text-primary font-bold">&gt;</span>
          <span>{label}</span>
          <span className="boot-cursor inline-block w-2 h-3.5 bg-primary rounded-[1px]" aria-hidden="true" />
        </p>
      </div>
    </div>
  );
};
