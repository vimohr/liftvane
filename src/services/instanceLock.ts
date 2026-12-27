const NAME = 'liftvane.database';
const TAKEOVER_TIMEOUT_MS = 3000;

export interface HandOver {
  /** Another window asked for the database: save and close it. The lock is released afterwards. */
  onRequested: () => Promise<void>;
  /** The lock was taken by force, so this window must not save any more. */
  onForced: () => void;
}

let acquired: Promise<void> | null = null;

/** Resolves with the function that releases the lock, once it is held. */
function hold(options: LockOptions, onForced: () => void): Promise<() => void> {
  return new Promise((resolve, reject) => {
    let held = false;
    navigator.locks
      .request(NAME, options, () => {
        held = true;
        return new Promise<void>((release) => resolve(release));
      })
      .catch((error: unknown) => {
        if (held) onForced();
        else reject(error);
      });
  });
}

async function takeOver({ onRequested, onForced }: HandOver): Promise<void> {
  const channel = new BroadcastChannel(NAME);
  channel.postMessage('hand-over');
  const signal = AbortSignal.timeout(TAKEOVER_TIMEOUT_MS);
  let release: () => void;
  try {
    release = await hold({ signal }, onForced);
  } catch (error) {
    if (!signal.aborted) throw error;
    // A window the system has frozen in the background cannot answer.
    release = await hold({ steal: true }, onForced);
  }
  channel.onmessage = () => {
    channel.close();
    onRequested()
      .catch((error: unknown) => console.error('Could not save before handing over', error))
      .finally(release);
  };
}

/**
 * Makes this window the only one using the browser database; the most recently opened window wins.
 *
 * The browser build keeps the database in memory and saves it as one image, so two open windows
 * would overwrite each other's workouts. On Android the installed app and a browser tab share
 * their storage. Browsers without Web Locks (or pages without HTTPS) run unguarded.
 */
export function acquireInstanceLock(handOver: HandOver): Promise<void> {
  if (!navigator.locks) return Promise.resolve();
  acquired ??= takeOver(handOver).catch((error: unknown) => {
    acquired = null;
    throw error;
  });
  return acquired;
}
