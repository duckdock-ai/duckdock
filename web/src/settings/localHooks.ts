import { useCallback, useEffect, useState } from 'react';
import type { LocalCatalog, LocalJob, LocalServer } from '../../../server/src/local/local.shared';
import { api } from '../platform/api';

type Notify = (m: string) => void;
export const LOCAL_JOB_CHANGED = 'duckdock-local-job';
export const LOCAL_SERVER_CHANGED = 'duckdock-local-server';

export const runLocal = <T>(name: string, input: object = {}): Promise<T> => api<{ output: T }>(`/commands/${name}`, 'POST', input).then((r) => r.output);

function useCommand<T>(name: string, event: string, notify: Notify): [T | null, () => void] {
  const [value, setValue] = useState<T | null>(null);
  const load = useCallback(() => { runLocal<T>(name).then(setValue).catch((e: Error) => notify(e.message)); }, [name, notify]);
  useEffect(() => {
    load();
    window.addEventListener(event, load);
    return () => window.removeEventListener(event, load);
  }, [event, load]);
  return [value, load];
}

export const useLocalCatalog = (notify: Notify) => useCommand<LocalCatalog>('local.catalog', LOCAL_JOB_CHANGED, notify);
export const useLocalServer = (notify: Notify) => useCommand<LocalServer>('local.server', LOCAL_SERVER_CHANGED, notify);

export function useLocalJobs(notify: Notify): LocalJob[] {
  const [jobs, setJobs] = useState<LocalJob[]>([]);
  useEffect(() => {
    let alive = true;
    runLocal<LocalJob[]>('local.jobs').then((all) => { if (alive) setJobs(all); }).catch((e: Error) => notify(e.message));
    const changed = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const job: LocalJob = event.detail;
      setJobs((all) => [job, ...all.filter((one) => one.id !== job.id)]);
    };
    window.addEventListener(LOCAL_JOB_CHANGED, changed);
    return () => { alive = false; window.removeEventListener(LOCAL_JOB_CHANGED, changed); };
  }, [notify]);
  return jobs;
}

export const setupJob = (jobs: LocalJob[]): LocalJob | undefined => jobs.find((job) => job.kind === 'setup' && job.status !== 'done');
