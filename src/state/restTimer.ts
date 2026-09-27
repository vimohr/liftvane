import { create } from 'zustand';
import {
  cancelRestNotification,
  cancelRestNotificationIfActive,
  scheduleRestNotification,
} from '@/services/restNotifications';

interface RestTimerState {
  /** Absolute end time so the countdown survives backgrounding and reloads. */
  endsAt: number | null;
  durationSeconds: number;
  label: string;
  start: (seconds: number, label?: string) => void;
  adjust: (seconds: number) => void;
  /** Ends the rest on user request and cancels its notification. */
  stop: () => void;
  /** Clears a rest that ran out; a pending notification survives while the app is in the background. */
  expire: () => void;
}

const STORAGE_KEY = 'liftvane.restTimer';

function persist(state: Pick<RestTimerState, 'endsAt' | 'durationSeconds' | 'label'>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    // Persistence only restores a running timer after a reload; the timer itself keeps working.
    console.warn('Could not persist the rest timer', error);
  }
}

function restore(): Pick<RestTimerState, 'endsAt' | 'durationSeconds' | 'label'> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        endsAt: number | null;
        durationSeconds: number;
        label: string;
      };
      if (parsed.endsAt && parsed.endsAt > Date.now()) return parsed;
    }
  } catch (error) {
    console.warn('Could not restore the rest timer', error);
  }
  return { endsAt: null, durationSeconds: 0, label: '' };
}

const reportNotificationError = (error: unknown) => console.warn('Rest notification failed', error);

export const useRestTimer = create<RestTimerState>((set, get) => ({
  ...restore(),
  start: (seconds, label = '') => {
    if (seconds <= 0) return;
    const endsAt = Date.now() + seconds * 1000;
    set({ endsAt, durationSeconds: seconds, label });
    persist({ endsAt, durationSeconds: seconds, label });
    void scheduleRestNotification(
      endsAt,
      label ? `Next: ${label}` : 'Time for your next set.',
    ).catch(reportNotificationError);
  },
  adjust: (seconds) => {
    const { endsAt, durationSeconds, label } = get();
    if (endsAt === null) return;
    const nextEnd = Math.max(Date.now(), endsAt + seconds * 1000);
    const nextDuration = Math.max(1, durationSeconds + seconds);
    set({ endsAt: nextEnd, durationSeconds: nextDuration });
    persist({ endsAt: nextEnd, durationSeconds: nextDuration, label });
    void scheduleRestNotification(
      nextEnd,
      label ? `Next: ${label}` : 'Time for your next set.',
    ).catch(reportNotificationError);
  },
  stop: () => {
    set({ endsAt: null, durationSeconds: 0, label: '' });
    persist({ endsAt: null, durationSeconds: 0, label: '' });
    void cancelRestNotification().catch(reportNotificationError);
  },
  expire: () => {
    set({ endsAt: null, durationSeconds: 0, label: '' });
    persist({ endsAt: null, durationSeconds: 0, label: '' });
    void cancelRestNotificationIfActive().catch(reportNotificationError);
  },
}));
