import { create } from 'zustand';
import { getOpenRouterKey } from '@/services/secureStorage';

interface CoachKeyState {
  /** null while unknown. */
  hasKey: boolean | null;
  error: string | null;
  refresh: () => Promise<void>;
}

/** Whether an OpenRouter key is stored. The key itself never enters React state. */
export const useCoachKey = create<CoachKeyState>((set) => ({
  hasKey: null,
  error: null,
  refresh: async () => {
    try {
      set({ hasKey: (await getOpenRouterKey()) !== null, error: null });
    } catch (error) {
      console.error('Could not read the API key from secure storage', error);
      set({ hasKey: false, error: error instanceof Error ? error.message : String(error) });
    }
  },
}));
