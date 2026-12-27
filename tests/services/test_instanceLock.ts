import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Holder {
  release: () => void;
  steal: () => void;
}

/** One exclusive lock with the parts of the Web Locks API the module uses. */
class FakeLockManager {
  private holder: Holder | null = null;
  private readonly waiting: (() => void)[] = [];

  request(_name: string, options: LockOptions, callback: () => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      const grant = () => {
        const holder: Holder = {
          release: () => {
            if (this.holder !== holder) return;
            this.holder = null;
            this.waiting.shift()?.();
            resolve();
          },
          steal: () => reject(new DOMException('Lock broken', 'AbortError')),
        };
        this.holder = holder;
        void callback().then(holder.release);
      };
      if (options.steal) {
        this.holder?.steal();
        grant();
      } else if (this.holder) {
        this.waiting.push(grant);
        options.signal?.addEventListener('abort', () => {
          this.waiting.splice(this.waiting.indexOf(grant), 1);
          reject(options.signal!.reason as Error);
        });
      } else {
        grant();
      }
    });
  }
}

// The module holds one lock per page, so each simulated window imports a fresh copy.
async function openWindow() {
  vi.resetModules();
  const { acquireInstanceLock } = await import('@/services/instanceLock');
  const handOver = { onRequested: vi.fn(async () => {}), onForced: vi.fn() };
  return { ...handOver, acquire: () => acquireInstanceLock(handOver) };
}

beforeEach(() => {
  vi.stubGlobal('navigator', { locks: new FakeLockManager() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('acquireInstanceLock', () => {
  it('hands the database over only after the older window has saved', async () => {
    const steps: string[] = [];
    const first = await openWindow();
    first.onRequested.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      steps.push('first saved');
    });
    await first.acquire();
    const second = await openWindow();
    await second.acquire();
    steps.push('second opened');
    expect(steps).toEqual(['first saved', 'second opened']);
    expect(second.onRequested).not.toHaveBeenCalled();
    expect(first.onForced).not.toHaveBeenCalled();
  });

  it('still hands over when saving fails', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = await openWindow();
    first.onRequested.mockRejectedValue(new Error('disk full'));
    await first.acquire();
    await (await openWindow()).acquire();
    expect(report).toHaveBeenCalledOnce();
  });

  it('takes the lock by force from a window that does not answer', async () => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => timeout(20));
    const frozen = await openWindow();
    frozen.onRequested.mockReturnValue(new Promise(() => {}));
    await frozen.acquire();
    await (await openWindow()).acquire();
    expect(frozen.onForced).toHaveBeenCalledOnce();
  });

  it('keeps the lock when the same window opens the database again', async () => {
    const window = await openWindow();
    await window.acquire();
    await window.acquire();
    expect(window.onRequested).not.toHaveBeenCalled();
  });

  it('runs unguarded where Web Locks are missing', async () => {
    vi.stubGlobal('navigator', {});
    await expect((await openWindow()).acquire()).resolves.toBeUndefined();
  });
});
