import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import type { Brand } from '../../types';
import { AdminButton, AdminModal, Field } from '../../pages/admin/AdminUi';
import { LogoPicker } from './MediaManager';

export function slugifyIdentifier(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

type SeriesDraft = { id: string; name: string; description: string };

export const BrandEditorModal: React.FC<{
  brand?: Brand | null;
  onClose(): void;
  onSaved(brand: Brand): void;
}> = ({ brand = null, onClose, onSaved }) => {
  const [name, setName] = useState(brand?.name ?? '');
  const [slug, setSlug] = useState(brand?.slug ?? brand?.id ?? '');
  const [slugEdited, setSlugEdited] = useState(Boolean(brand));
  const [description, setDescription] = useState(brand?.description ?? '');
  const [logoUrl, setLogoUrl] = useState<string | null>(brand?.logoUrl ?? null);
  const [seriesList, setSeriesList] = useState<SeriesDraft[]>(
    brand?.seriesList.map(s => ({ id: s.id, name: s.name, description: s.description ?? '' })) ?? []
  );
  const [seriesName, setSeriesName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function handleNameChange(value: string) {
    setName(value);
    if (!brand && !slugEdited) {
      setSlug(slugifyIdentifier(value));
    }
  }

  function addSeries() {
    const cleanName = seriesName.trim();
    if (!cleanName) return;
    const id = slugifyIdentifier(cleanName);
    if (!id) return;
    if (seriesList.some(s => s.id === id)) {
      setError(`Series "${cleanName}" already exists in this brand.`);
      return;
    }
    setError('');
    setSeriesList(prev => [...prev, { id, name: cleanName, description: '' }]);
    setSeriesName('');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const cleanName = name.trim();
    const cleanSlug = slug.trim();
    if (!cleanName) {
      setError('Brand name is required.');
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
      setError('Brand identifier must use lowercase letters, numbers, and hyphens only.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const cleanSeries = seriesList.map(s => ({
        id: s.id,
        name: s.name.trim(),
        ...(s.description.trim() ? { description: s.description.trim() } : {}),
      }));
      const res = brand
        ? await api<{ brand: Brand }>(`/api/admin/brands/${encodeURIComponent(brand.slug || brand.id)}`, 'PATCH', {
            name: cleanName,
            description: description.trim(),
            logoUrl,
            seriesList: cleanSeries,
          })
        : await api<{ brand: Brand }>('/api/admin/brands', 'POST', {
            slug: cleanSlug,
            name: cleanName,
            description: description.trim(),
            logoUrl,
            seriesList: cleanSeries,
          });
      onSaved(res.brand);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save brand.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminModal title={brand ? `Edit brand: ${brand.name}` : 'Create new brand'} onClose={() => !busy && onClose()}>
      <form onSubmit={submit} className="au-stack" style={{ gap: '16px' }}>
        <div className="au-grid-2" style={{ gap: '14px' }}>
          <Field label="Brand name *">
            <input required maxLength={180} value={name} onChange={e => handleNameChange(e.target.value)} />
          </Field>
          <Field
            label="Brand identifier (slug) *"
            help={brand ? 'Identifier cannot be changed after creation.' : 'Lowercase letters, numbers and hyphens.'}
          >
            <input
              required
              disabled={Boolean(brand)}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              maxLength={96}
              value={slug}
              onChange={e => {
                setSlugEdited(true);
                setSlug(e.target.value);
              }}
            />
          </Field>
        </div>

        <Field label="Description">
          <textarea
            rows={3}
            maxLength={4000}
            placeholder="Short overview of this manufacturer or product line…"
            value={description}
            onChange={e => setDescription(e.target.value)}
          />
        </Field>

        <div className="au-field">
          <span>Brand logo</span>
          <LogoPicker logoUrl={logoUrl} brandName={name || 'Brand'} onChange={setLogoUrl} />
        </div>

        <div className="au-field">
          <span>Associated series</span>
          <div className="au-toolbar" style={{ marginTop: '4px' }}>
            <input
              aria-label="New series name"
              placeholder="e.g. ROG Strix, UltraSharp, Ryzen…"
              value={seriesName}
              onChange={e => setSeriesName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addSeries();
                }
              }}
              style={{ flex: 1 }}
            />
            <AdminButton size="sm" onClick={addSeries}>
              <Plus size={14} /> Add series
            </AdminButton>
          </div>
          {seriesList.length > 0 && (
            <div className="au-stack" style={{ gap: '6px', marginTop: '8px' }}>
              {seriesList.map(s => (
                <div key={s.id} className="au-preview" style={{ padding: '8px 12px' }}>
                  <div className="au-actions" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <strong>{s.name}</strong>{' '}
                      <small className="au-muted">({s.id})</small>
                    </div>
                    <AdminButton
                      size="sm"
                      aria-label={`Remove ${s.name}`}
                      onClick={() => setSeriesList(prev => prev.filter(item => item.id !== s.id))}
                    >
                      <Trash2 size={13} />
                    </AdminButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="au-error">
            {error}
          </p>
        )}

        <div className="au-actions" style={{ justifyContent: 'flex-end' }}>
          <AdminButton disabled={busy} onClick={onClose}>
            Cancel
          </AdminButton>
          <button type="submit" className="au-button primary" disabled={busy}>
            {busy ? 'Saving…' : brand ? 'Save brand' : 'Create brand'}
          </button>
        </div>
      </form>
    </AdminModal>
  );
};
