import { useSearchParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { bySlug, productsPage } from '../../services/catalog';

export function useCatalogRequest<T>(key: string, load: (key: string) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; attempt: number; data?: T; error?: string }>();
  useEffect(() => {
    let current = true;
    load(key).then(data => {
      if (current) setState({ key, attempt, data });
    }, error => {
      if (current) setState({ key, attempt, error: error instanceof Error ? error.message : 'Could not load the catalogue.' });
    });
    return () => { current = false; };
  }, [key, load, attempt]);
  const result = state?.key === key && state.attempt === attempt ? state : undefined;
  return { data: result?.data, error: result?.error, loading: !result, retry: () => setAttempt(n => n + 1) };
}
const loadPage = (query: string) => productsPage(new URLSearchParams(query));
export const useProductPage = (params: URLSearchParams) => useCatalogRequest(params.toString(), loadPage);
export const useProduct = (slug?: string) => useCatalogRequest(slug ?? '', bySlug);

export function CatalogStatus({ error, retry }: { error?: string; retry: () => void }) {
  return <div className="shop-container py-8" role={error ? 'alert' : 'status'}>
    {error || 'Loading catalogue…'} {error && <button className="underline" onClick={retry}>Try again</button>}
  </div>;
}

export function PageLinks({ page, total, limit }: { page: number; total: number; limit: number }) {
  const [params, setParams] = useSearchParams();
  const pages = Math.ceil(total / limit);
  if (pages <= 1 && page === 1) return null;
  function go(number: number) {
    const next = new URLSearchParams(params);
    if (number === 1) next.delete('page'); else next.set('page', String(number));
    setParams(next);
  }
  return <nav aria-label="Product pages" className="my-6 flex justify-center items-center gap-4">
    <button disabled={page <= 1} onClick={() => go(page - 1)}>Previous</button>
    <span>Page {page} of {Math.max(1,pages)}</span>
    <button disabled={page >= pages} onClick={() => go(page + 1)}>Next</button>
  </nav>;
}

const searchProducts = async (query: string) => query
  ? (await productsPage(new URLSearchParams({ q: query, limit: '8' }))).products : [];
export function useProductSuggestions(input: string) {
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(input.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [input]);
  const result = useCatalogRequest(query, searchProducts);
  return query === input.trim() ? result : { ...result, data: undefined, loading: true, error: undefined };
}
