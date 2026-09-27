import { useEffect, useEffectEvent, useState, type DependencyList } from 'react';
import { useApp } from '@/app/AppContext';
import { ALL_TABLES, type Database } from '@/db/database';

export interface LiveQueryResult<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

/**
 * Runs `query` and re-runs it whenever the database reports changes to one of `tables` (all
 * tables by default). Results of superseded runs are discarded, and bursts of changes coalesce
 * into one re-run.
 */
export function useLiveQuery<T>(
  query: (db: Database) => Promise<T>,
  deps: DependencyList,
  tables?: readonly string[],
): LiveQueryResult<T> {
  const { db } = useApp();
  const [state, setState] = useState<LiveQueryResult<T>>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const runQuery = useEffectEvent(() => query(db));
  const tableKey = tables?.join(',') ?? '';

  useEffect(() => {
    let active = true;
    let sequence = 0;
    let scheduled = false;
    const watched = tableKey === '' ? null : new Set(tableKey.split(','));

    const run = () => {
      scheduled = false;
      const current = ++sequence;
      runQuery().then(
        (data) => {
          if (active && current === sequence) setState({ data, error: undefined, loading: false });
        },
        (error: unknown) => {
          if (!active || current !== sequence) return;
          console.error('Live query failed', error);
          setState((previous) => ({ data: previous.data, error, loading: false }));
        },
      );
    };

    run();
    const unsubscribe = db.subscribe((changed) => {
      if (watched && !changed.has(ALL_TABLES) && ![...changed].some((table) => watched.has(table)))
        return;
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(run);
    });
    return () => {
      active = false;
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller-provided dependency list
  }, [db, tableKey, ...deps]);

  return state;
}
