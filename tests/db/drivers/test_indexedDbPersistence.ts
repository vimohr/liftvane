import { IDBDatabase, IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIndexedDbPersistence } from '@/db/drivers/indexedDbPersistence';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createIndexedDbPersistence', () => {
  it('returns null first and the last saved image afterwards', async () => {
    const persistence = createIndexedDbPersistence('test');
    expect(await persistence.load()).toBeNull();
    await persistence.save(new Uint8Array([1]));
    await persistence.save(new Uint8Array([2, 3]));
    expect(await createIndexedDbPersistence('test').load()).toEqual(new Uint8Array([2, 3]));
  });

  it('opens a new connection when the browser has ended the old one', async () => {
    const persistence = createIndexedDbPersistence('test');
    await persistence.save(new Uint8Array([1]));
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
      throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
    });
    await persistence.save(new Uint8Array([2]));
    expect(await persistence.load()).toEqual(new Uint8Array([2]));
  });

  it('reports other failures without a second attempt', async () => {
    const persistence = createIndexedDbPersistence('test');
    await persistence.load();
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    await expect(persistence.save(new Uint8Array([1]))).rejects.toThrow('Full');
    expect(transaction).toHaveBeenCalledOnce();
  });

  it('opens the store again after opening it failed', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const persistence = createIndexedDbPersistence('test');
    await expect(persistence.load()).rejects.toThrow('Blocked');
    expect(await persistence.load()).toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  });
});
