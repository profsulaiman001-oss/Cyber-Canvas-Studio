import { createContext, useContext } from 'react';
import type { PageManagerApi } from '@/hooks/usePageManager';

export const PageManagerContext = createContext<PageManagerApi | null>(null);

export function usePageManagerApi(): PageManagerApi {
  const ctx = useContext(PageManagerContext);
  if (!ctx) throw new Error('usePageManagerApi must be used within the editor page');
  return ctx;
}
