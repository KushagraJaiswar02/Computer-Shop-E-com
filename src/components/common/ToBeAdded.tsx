import React from 'react';

/** A detail only the business can supply. See src/config/business.ts. */
export const ToBeAdded: React.FC<{ what: string }> = ({ what }) => (
  <span className="rounded border border-dashed border-warning/60 bg-warning/10 px-1.5 py-0.5 text-warning-ink">[{what}: to be added by the shop]</span>
);
