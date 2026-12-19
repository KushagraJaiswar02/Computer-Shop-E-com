import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ImagePlus,
  Images,
  Link2,
  Search,
  Star,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api, uploadMedia } from '../../services/api';
import { useLoad } from '../../features/checkout/Orders';
import {
  AdminButton,
  AdminModal,
  EmptyState,
  LoadingSkeleton,
  PaginationBar,
  StatusBadge,
} from '../../pages/admin/AdminUi';

export interface MediaItemValue {
  url: string;
  alt: string;
  mediaId?: string;
}

export interface UploadedMediaAsset {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  alt: string;
  url: string;
  createdAt: string;
}

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function validateClientFile(file: File): string | null {
  if (!ALLOWED_TYPES.has(file.type)) {
    return `${file.name}: Only JPEG, PNG, and WebP images are supported.`;
  }
  if (file.size === 0) return `${file.name}: File is empty.`;
  if (file.size > MAX_BYTES) return `${file.name}: Exceeds 5 MB limit.`;
  return null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MediaLibraryModal: React.FC<{
  multiple?: boolean;
  selectedUrls?: string[];
  onSelect(items: MediaItemValue[]): void;
  onClose(): void;
}> = ({ multiple = false, selectedUrls = [], onSelect, onClose }) => {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<MediaItemValue[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const params = new URLSearchParams({ page: String(page), limit: '24' });
  if (search.trim()) params.set('q', search.trim());
  const { data, error: loadError, reload } = useLoad<{ items: UploadedMediaAsset[]; total: number }>(
    `/api/admin/media?${params}`
  );

  async function handleQuickUpload(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const invalid = validateClientFile(file);
        if (invalid) throw new Error(invalid);
        await uploadMedia<{ media: UploadedMediaAsset }>('/api/admin/media', file);
      }
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function removeAsset(asset: UploadedMediaAsset, event: React.MouseEvent) {
    event.stopPropagation();
    if (!window.confirm(`Delete "${asset.originalName}" from the media library?`)) return;
    setError('');
    try {
      await api(`/api/admin/media/${encodeURIComponent(asset.id)}`, 'DELETE', {});
      setPicked(prev => prev.filter(item => item.mediaId !== asset.id));
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete media asset.');
    }
  }

  function togglePick(asset: UploadedMediaAsset) {
    const entry: MediaItemValue = { url: asset.url, alt: asset.alt, mediaId: asset.id };
    if (!multiple) {
      onSelect([entry]);
      onClose();
      return;
    }
    setPicked(prev =>
      prev.some(item => item.url === asset.url)
        ? prev.filter(item => item.url !== asset.url)
        : [...prev, entry]
    );
  }

  return (
    <AdminModal title="Media library" onClose={onClose} wide>
      <div className="au-stack">
        <div className="au-toolbar">
          <label className="au-search">
            <Search size={16} />
            <input
              aria-label="Search media library"
              placeholder="Search uploaded images…"
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple={multiple}
            className="hidden"
            onChange={e => {
              void handleQuickUpload(e.target.files);
              e.target.value = '';
            }}
          />
          <AdminButton variant="primary" disabled={uploading} onClick={() => fileInput.current?.click()}>
            <UploadCloud size={15} /> {uploading ? 'Uploading…' : 'Upload image'}
          </AdminButton>
        </div>

        {(error || loadError) && (
          <p role="alert" className="au-error">
            {error || loadError}
          </p>
        )}

        {!data && !loadError ? (
          <LoadingSkeleton rows={3} label="Loading media library" />
        ) : data?.items.length === 0 ? (
          <EmptyState
            icon={<Images size={20} />}
            title="No uploaded images yet"
            description="Upload JPEG, PNG, or WebP images (up to 5 MB) to reuse them across products and brands."
          />
        ) : (
          data && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {data.items.map(asset => {
                  const isPicked = picked.some(p => p.url === asset.url);
                  const alreadyInProduct = selectedUrls.includes(asset.url);
                  return (
                    <div
                      key={asset.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => togglePick(asset)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          togglePick(asset);
                        }
                      }}
                      className="au-preview"
                      style={{
                        padding: '10px',
                        cursor: 'pointer',
                        borderColor: isPicked ? 'var(--au-accent)' : undefined,
                        boxShadow: isPicked ? '0 0 0 2px rgb(var(--color-primary) / 0.25)' : undefined,
                      }}
                    >
                      <div style={{ position: 'relative' }}>
                        <img
                          src={asset.url}
                          alt={asset.alt || asset.originalName}
                          style={{ width: '100%', height: '110px', objectFit: 'contain', marginBottom: '8px', background: 'rgb(var(--color-media-surface))', borderRadius: 'var(--radius-md)' }}
                        />
                        {(isPicked || alreadyInProduct) && (
                          <span
                            className="au-pill tone-info"
                            style={{ position: 'absolute', top: '6px', right: '6px' }}
                          >
                            <Check size={12} /> {isPicked ? 'Selected' : 'Added'}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 'var(--text-xs)' }}>
                        <strong className="block truncate">{asset.originalName}</strong>
                        <div className="au-actions" style={{ justifyContent: 'space-between', marginTop: '4px' }}>
                          <span className="au-muted">{formatBytes(asset.sizeBytes)}</span>
                          <AdminButton
                            size="sm"
                            aria-label={`Delete ${asset.originalName}`}
                            onClick={e => void removeAsset(asset, e)}
                          >
                            <Trash2 size={12} />
                          </AdminButton>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <PaginationBar total={data.total} page={page} pageSize={24} label="images" onPageChange={setPage} />
            </>
          )
        )}

        {multiple && (
          <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
            <AdminButton onClick={onClose}>Cancel</AdminButton>
            <AdminButton
              variant="primary"
              disabled={!picked.length}
              onClick={() => {
                onSelect(picked);
                onClose();
              }}
            >
              Add {picked.length || ''} selected
            </AdminButton>
          </div>
        )}
      </div>
    </AdminModal>
  );
};

export const ProductMediaUploader: React.FC<{
  items: MediaItemValue[];
  max?: number;
  onChange(items: MediaItemValue[]): void;
}> = ({ items, max = 12, onChange }) => {
  const [draggingOver, setDraggingOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [uploads, setUploads] = useState<{ id: string; name: string; progress: number; error?: string }[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList?.length) return;
    const files = Array.from(fileList).slice(0, Math.max(0, max - items.length));
    const newItems: MediaItemValue[] = [];

    for (const file of files) {
      const id = crypto.randomUUID();
      const validationError = validateClientFile(file);
      if (validationError) {
        setUploads(prev => [...prev, { id, name: file.name, progress: 0, error: validationError }]);
        continue;
      }
      setUploads(prev => [...prev, { id, name: file.name, progress: 5 }]);
      try {
        const res = await uploadMedia<{ media: UploadedMediaAsset }>('/api/admin/media', file, '', pct => {
          setUploads(prev => prev.map(u => (u.id === id ? { ...u, progress: pct } : u)));
        });
        newItems.push({ url: res.media.url, alt: res.media.alt, mediaId: res.media.id });
        setUploads(prev => prev.filter(u => u.id !== id));
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Upload failed.';
        setUploads(prev => prev.map(u => (u.id === id ? { ...u, error: `${file.name}: ${msg}` } : u)));
      }
    }

    if (newItems.length) {
      onChange([...items, ...newItems].slice(0, max));
    }
  }

  function moveItem(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  }

  function makePrimary(index: number) {
    moveItem(index, 0);
  }

  function removeAt(index: number) {
    onChange(items.filter((_, i) => i !== index));
  }

  function updateAlt(index: number, alt: string) {
    onChange(items.map((item, i) => (i === index ? { ...item, alt } : item)));
  }

  function addByUrl() {
    const raw = urlInput.trim();
    setUrlError('');
    if (!raw) return;
    if (/[\\\s]/.test(raw) || (!raw.startsWith('/') && !raw.startsWith('https://')) || raw.startsWith('//')) {
      setUrlError('Enter an HTTPS URL or site-relative path (e.g. /brand/image.webp).');
      return;
    }
    if (items.length >= max) {
      setUrlError(`Maximum ${max} images per product.`);
      return;
    }
    onChange([...items, { url: raw, alt: '' }]);
    setUrlInput('');
  }

  return (
    <div className="au-stack" style={{ gap: '14px' }}>
      <div
        onDragOver={e => {
          e.preventDefault();
          setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDraggingOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className="au-preview"
        style={{
          borderStyle: 'dashed',
          borderColor: draggingOver ? 'var(--au-accent)' : undefined,
          textAlign: 'center',
          padding: '22px 16px',
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={e => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <UploadCloud size={24} style={{ margin: '0 auto 8px', color: 'var(--au-accent)' }} />
        <p style={{ fontWeight: 600 }}>Drag and drop product images here</p>
        <p className="au-muted" style={{ fontSize: 'var(--text-xs)', marginBottom: '12px' }}>
          JPEG, PNG, or WebP up to 5 MB each · Up to {max} images ({items.length}/{max} used)
        </p>
        <div className="au-actions" style={{ justifyContent: 'center' }}>
          <AdminButton variant="primary" size="sm" disabled={items.length >= max} onClick={() => fileInput.current?.click()}>
            <ImagePlus size={14} /> Upload from device
          </AdminButton>
          <AdminButton size="sm" disabled={items.length >= max} onClick={() => setLibraryOpen(true)}>
            <Images size={14} /> Choose from media library
          </AdminButton>
        </div>
      </div>

      {uploads.length > 0 && (
        <div className="au-stack" style={{ gap: '8px' }}>
          {uploads.map(u => (
            <div key={u.id} className="au-preview" style={{ padding: '10px 12px' }}>
              <div className="au-actions" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>{u.name}</span>
                {u.error ? (
                  <AdminButton size="sm" onClick={() => setUploads(prev => prev.filter(x => x.id !== u.id))}>
                    Dismiss
                  </AdminButton>
                ) : (
                  <span className="au-num au-muted" style={{ fontSize: 'var(--text-xs)' }}>
                    {u.progress}%
                  </span>
                )}
              </div>
              {u.error ? (
                <p role="alert" className="au-error" style={{ fontSize: 'var(--text-xs)', marginTop: '4px' }}>
                  {u.error}
                </p>
              ) : (
                <div className="au-bar-track" style={{ marginTop: '6px' }}>
                  <div className="au-bar-fill" style={{ width: `${u.progress}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {items.map((item, idx) => (
            <div
              key={`${item.url}-${idx}`}
              draggable
              onDragStart={() => setDragIndex(idx)}
              onDragOver={e => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null) moveItem(dragIndex, idx);
                setDragIndex(null);
              }}
              onDragEnd={() => setDragIndex(null)}
              className="au-preview"
              style={{
                padding: '12px',
                cursor: 'grab',
                borderColor: idx === 0 ? 'var(--au-accent)' : undefined,
                opacity: dragIndex === idx ? 0.5 : 1,
              }}
            >
              <div style={{ position: 'relative' }}>
                <img
                  src={item.url}
                  alt={item.alt || `Product image ${idx + 1}`}
                  style={{ width: '100%', height: '130px', objectFit: 'contain', marginBottom: '8px', background: 'rgb(var(--color-media-surface))', borderRadius: 'var(--radius-md)' }}
                />
                {idx === 0 && (
                  <span className="au-pill tone-info" style={{ position: 'absolute', top: '6px', left: '6px' }}>
                    <Star size={11} /> Primary
                  </span>
                )}
              </div>
              <input
                aria-label={`Alt text for image ${idx + 1}`}
                placeholder="Image alt text (optional)"
                maxLength={200}
                value={item.alt}
                onChange={e => updateAlt(idx, e.target.value)}
                style={{ width: '100%', marginBottom: '8px', fontSize: 'var(--text-xs)' }}
              />
              <div className="au-actions" style={{ justifyContent: 'space-between' }}>
                <div className="au-actions" style={{ gap: '4px' }}>
                  <AdminButton size="sm" aria-label="Move image left" disabled={idx === 0} onClick={() => moveItem(idx, idx - 1)}>
                    <ArrowLeft size={13} />
                  </AdminButton>
                  <AdminButton
                    size="sm"
                    aria-label="Move image right"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, idx + 1)}
                  >
                    <ArrowRight size={13} />
                  </AdminButton>
                  {idx !== 0 && (
                    <AdminButton size="sm" onClick={() => makePrimary(idx)}>
                      Set primary
                    </AdminButton>
                  )}
                </div>
                <AdminButton size="sm" variant="danger" aria-label="Remove image" onClick={() => removeAt(idx)}>
                  <Trash2 size={13} />
                </AdminButton>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="au-toolbar">
        <label className="au-search">
          <Link2 size={15} />
          <input
            aria-label="Add image by URL"
            placeholder="Or paste HTTPS / site-relative image URL…"
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
          />
        </label>
        <AdminButton size="sm" onClick={addByUrl}>
          Add URL
        </AdminButton>
      </div>
      {urlError && (
        <p role="alert" className="au-error" style={{ fontSize: 'var(--text-xs)' }}>
          {urlError}
        </p>
      )}

      {libraryOpen && (
        <MediaLibraryModal
          multiple
          selectedUrls={items.map(i => i.url)}
          onSelect={picked => {
            const unique = picked.filter(p => !items.some(existing => existing.url === p.url));
            onChange([...items, ...unique].slice(0, max));
          }}
          onClose={() => setLibraryOpen(false)}
        />
      )}
    </div>
  );
};

export const LogoPicker: React.FC<{
  logoUrl: string | null;
  brandName?: string;
  onChange(url: string | null): void;
}> = ({ logoUrl, brandName = 'Brand', onChange }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function handleFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const invalid = validateClientFile(file);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await uploadMedia<{ media: UploadedMediaAsset }>('/api/admin/media', file, `${brandName} logo`);
      onChange(res.media.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Logo upload failed.');
    } finally {
      setBusy(false);
    }
  }

  const initials = brandName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || 'BR';

  return (
    <div className="au-stack" style={{ gap: '10px' }}>
      <div className="au-actions" style={{ gap: '14px' }}>
        <div
          style={{
            width: '64px',
            height: '64px',
            borderRadius: 'var(--radius-lg)',
            border: '1px solid var(--au-line)',
            background: 'var(--au-soft)',
            display: 'grid',
            placeItems: 'center',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          {logoUrl ? (
            <img src={logoUrl} alt={`${brandName} logo`} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '6px' }} />
          ) : (
            <span style={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--au-muted)' }}>{initials}</span>
          )}
        </div>
        <div className="au-actions">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={e => {
              void handleFile(e.target.files);
              e.target.value = '';
            }}
          />
          <AdminButton size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            <UploadCloud size={14} /> {busy ? 'Uploading…' : logoUrl ? 'Replace logo' : 'Upload logo'}
          </AdminButton>
          <AdminButton size="sm" disabled={busy} onClick={() => setLibraryOpen(true)}>
            <Images size={14} /> Media library
          </AdminButton>
          {logoUrl && (
            <AdminButton size="sm" variant="danger" disabled={busy} onClick={() => onChange(null)}>
              Remove
            </AdminButton>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="au-error" style={{ fontSize: 'var(--text-xs)' }}>
          {error}
        </p>
      )}
      {libraryOpen && (
        <MediaLibraryModal
          multiple={false}
          selectedUrls={logoUrl ? [logoUrl] : []}
          onSelect={picked => {
            if (picked[0]) onChange(picked[0].url);
          }}
          onClose={() => setLibraryOpen(false)}
        />
      )}
    </div>
  );
};
