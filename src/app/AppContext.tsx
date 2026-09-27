import { createContext, use } from 'react';
import type { Database } from '@/db/database';
import type { DeepPartial } from '@/db/repositories/settings';
import type { AppSettings } from '@/types/settings';

export interface AppContextValue {
  db: Database;
  platform: string;
  settings: AppSettings;
  updateSettings: (patch: DeepPartial<AppSettings>) => Promise<AppSettings>;
  /** Writes pending browser-preview data to IndexedDB; undefined on native platforms. */
  flush?: () => Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = use(AppContext);
  if (!value) throw new Error('useApp must be used inside <AppContext>');
  return value;
}
