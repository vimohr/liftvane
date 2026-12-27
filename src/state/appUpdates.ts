import { create } from 'zustand';
import { errorMessage } from '@/app/format';
import { checkAndroidUpdate, type UpdateCheck } from '@/services/appUpdates';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RETRY_INTERVAL_MS = 60 * 1000;
let inFlight: Promise<void> | null = null;

interface AppUpdatesState {
  result: UpdateCheck | null;
  checking: boolean;
  error: string | null;
  checkedAt: number | null;
  dismissedVersion: number | null;
  check: (force?: boolean) => Promise<void>;
  dismiss: (versionCode: number) => void;
}

export const useAppUpdates = create<AppUpdatesState>((set, get) => ({
  result: null,
  checking: false,
  error: null,
  checkedAt: null,
  dismissedVersion: null,
  dismiss: (dismissedVersion) => set({ dismissedVersion }),
  check: (force = false) => {
    if (inFlight) return inFlight;
    const { checkedAt, error } = get();
    const interval = error ? RETRY_INTERVAL_MS : CHECK_INTERVAL_MS;
    if (!force && checkedAt !== null && Date.now() - checkedAt < interval) return Promise.resolve();
    set({ checking: true, error: null });
    inFlight = checkAndroidUpdate()
      .then(
        (result) => set({ result, checkedAt: Date.now() }),
        // A network failure is visible in Settings and never prevents offline logging.
        (error: unknown) => set({ error: errorMessage(error), checkedAt: Date.now() }),
      )
      .finally(() => {
        inFlight = null;
        set({ checking: false });
      });
    return inFlight;
  },
}));
