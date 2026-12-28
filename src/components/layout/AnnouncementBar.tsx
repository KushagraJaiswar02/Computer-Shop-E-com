import React from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';

export const AnnouncementBar: React.FC = () => {
  const { announcement } = useStore().homepageConfig;
  if (!announcement.enabled || !announcement.text.trim()) return null;
  const url = announcement.linkUrl ?? '';
  const label = announcement.linkText || 'Learn more';
  return (
    <div className="border-b border-border bg-surface-elevated px-4 py-2 text-center text-xs text-main [overflow-wrap:anywhere]">
      {announcement.highlightText && <strong className="mr-2 text-accent">{announcement.highlightText}</strong>}
      <span>{announcement.text}</span>
      {url.startsWith('/') && !url.startsWith('//') && <Link className="ml-2 underline" to={url}>{label}</Link>}
      {/^https?:\/\//i.test(url) && <a className="ml-2 underline" href={url} rel="noreferrer">{label}</a>}
    </div>
  );
};
