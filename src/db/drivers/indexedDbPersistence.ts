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

/** Stores the sql.js database image under one IndexedDB key (browser preview only). */
export function createIndexedDbPersistence(name: string): SqlJsPersistence {
  const database = openStore(name);
  return {
    async load() {
      const db = await database;
      const value = await requestToPromise(
        db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY),
      );
      return value instanceof Uint8Array ? value : null;
    },
    async save(image) {
      const db = await database;
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(image, KEY);
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('IndexedDB write failed'));
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('IndexedDB write aborted'));
      });
    },
  };
}
