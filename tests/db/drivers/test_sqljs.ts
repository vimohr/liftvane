import { describe, expect, it, vi } from 'vitest';
import { SqlJsDriver, type SqlJsPersistence } from '@/db/drivers/sqljs';
import { loadSqlJs } from '../../fixtures';

function memoryPersistence(): SqlJsPersistence & { saves: number; image: Uint8Array | null } {
  const store = {
    saves: 0,
    image: null as Uint8Array | null,
    async load() {
      return store.image;
    },
    async save(image: Uint8Array) {
      store.saves += 1;
      store.image = image;
    },
  };
  return store;
}

describe('SqlJsDriver', () => {
  it('persists after writes and restores from the saved image', async () => {
    const sql = await loadSqlJs();
    const persistence = memoryPersistence();
    const driver = await SqlJsDriver.create(sql, { persistence });
    await driver.execScript('CREATE TABLE t (x INTEGER)');
    await driver.run('INSERT INTO t VALUES (?)', [42]);
    await driver.flush();
    expect(persistence.saves).toBe(1);

    const reopened = await SqlJsDriver.create(sql, { persistence });
    expect(await reopened.query('SELECT x FROM t')).toEqual([{ x: 42 }]);
  });

  it('debounces background saves', async () => {
    vi.useFakeTimers();
    try {
      const persistence = memoryPersistence();
      const driver = await SqlJsDriver.create(await loadSqlJs(), { persistence });
      await driver.execScript('CREATE TABLE t (x INTEGER)');
      for (let index = 0; index < 5; index += 1)
        await driver.run('INSERT INTO t VALUES (?)', [index]);
      expect(persistence.saves).toBe(0);
      await vi.runAllTimersAsync();
      expect(persistence.saves).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not save in the middle of a transaction', async () => {
    const persistence = memoryPersistence();
    const driver = await SqlJsDriver.create(await loadSqlJs(), { persistence });
    await driver.execScript('CREATE TABLE t (x INTEGER)');
    await driver.flush();
    const saves = persistence.saves;
    await driver.begin();
    await driver.run('INSERT INTO t VALUES (1)');
    await driver.flush();
    expect(persistence.saves).toBe(saves);
    await driver.commit();
    await driver.flush();
    expect(persistence.saves).toBe(saves + 1);
  });

  it('keeps foreign keys enabled after exporting an image', async () => {
    const driver = await SqlJsDriver.create(await loadSqlJs());
    await driver.execScript(
      'CREATE TABLE p (id TEXT PRIMARY KEY); CREATE TABLE c (p_id TEXT REFERENCES p (id));',
    );
    driver.exportImage();
    await expect(driver.run("INSERT INTO c VALUES ('missing')")).rejects.toThrow(/FOREIGN KEY/);
  });

  it('never overwrites the stored image after it was detached', async () => {
    const persistence = memoryPersistence();
    const driver = await SqlJsDriver.create(await loadSqlJs(), { persistence });
    await driver.execScript('CREATE TABLE t (x INTEGER)');
    driver.detach();
    await driver.run('INSERT INTO t VALUES (1)');
    await driver.close();
    expect(persistence.saves).toBe(0);
  });

  it('reports background save failures to the handler and retries on flush', async () => {
    vi.useFakeTimers();
    try {
      const errors: unknown[] = [];
      let fail = true;
      const persistence: SqlJsPersistence = {
        load: async () => null,
        save: async () => {
          if (fail) throw new Error('disk full');
        },
      };
      const driver = await SqlJsDriver.create(await loadSqlJs(), {
        persistence,
        onPersistError: (error) => errors.push(error),
      });
      await driver.execScript('CREATE TABLE t (x INTEGER)');
      await vi.runAllTimersAsync();
      expect(errors).toHaveLength(1);
      fail = false;
      await expect(driver.flush()).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
