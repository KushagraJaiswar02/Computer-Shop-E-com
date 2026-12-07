import { useMemo } from 'react';
import { useStore } from '../../context/StoreContext';
import { buildCategoryDirectory } from '../../data/categories';

export const useCategoryDirectory = () => {
  const { categories } = useStore();
  return useMemo(() => buildCategoryDirectory([], categories), [categories]);
};
