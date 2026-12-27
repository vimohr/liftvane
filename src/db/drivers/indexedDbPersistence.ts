import type { SqlJsPersistence } from './sqljs';

const STORE = 'images';
const KEY = 'main';

function openStore(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${name}-sqljs`, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

const isConnectionLost = (error: unknown): boolean =>
  error instanceof DOMException &&
  (error.name === 'InvalidStateError' || error.name === 'UnknownError');

/** Stores the sql.js database image under one IndexedDB key (web app only). */
export function createIndexedDbPersistence(name: string): SqlJsPersistence {
  let connection: Promise<IDBDatabase> | null = null;
  const connect = () =>
    (connection ??= openStore(name).catch((error: unknown) => {
      connection = null;
      throw error;
    }));

  async function withConnection<T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> {
    const db = await connect();
    try {
      return await work(db);
    } catch (error) {
      if (!isConnectionLost(error)) throw error;
      // iOS ends the IndexedDB process of a suspended app. The old connection then fails for good,
      // while a new one works.
      connection = null;
      return work(await connect());
    }
  }

  return {
    load: () =>
      withConnection(async (db) => {
        const value = await requestToPromise(
          db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY),
        );
        return value instanceof Uint8Array ? value : null;
      }),
    save: (image) =>
      withConnection(async (db) => {
        // Strict: Chromium otherwise reports success before the data has reached the disk.
        const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' });
        transaction.objectStore(STORE).put(image, KEY);
        await new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onerror = () =>
            reject(transaction.error ?? new Error('IndexedDB write failed'));
          transaction.onabort = () =>
            reject(transaction.error ?? new Error('IndexedDB write aborted'));
        });
      }),
  };
}
