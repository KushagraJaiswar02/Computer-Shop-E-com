import { useMemo } from 'react';
import { useStore } from '../../context/StoreContext';
import { buildCategoryDirectory } from '../../data/categories';

export const useCategoryDirectory = () => {
  const { products, categories } = useStore();
  return useMemo(() => buildCategoryDirectory(products, categories), [products, categories]);
};
