import { useEffect, useState } from 'react';
import { bySlug } from '../../services/catalog';
import type { Product } from '../../types';

/** The products an admin picked, in order. Ones no longer in the shop are skipped. */
export function useSelectedProducts(ids: string[]) {
  const key = JSON.stringify(ids);
  const [rows, setRows] = useState<Product[]>([]);
  useEffect(() => {
    let current = true;
    Promise.all((JSON.parse(key) as string[]).map(id => bySlug(id).catch(() => null)))
      .then(found => { if (current) setRows(found.filter((row): row is Product => !!row)); });
    return () => { current = false; };
  }, [key]);
  return rows;
}
export const selectedFirst = (selected: Product[], rest: Product[], limit: number) =>
  [...new Map([...selected, ...rest].map(row => [row.id, row])).values()].slice(0, limit);
