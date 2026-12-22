import type { Effort } from '../../../server/src/platform/effort.shared';
import { useEffect, useState } from 'react';
import { api } from './api';

export interface OfferedModel { id: string; name: string; description: string; standard?: boolean; resolves?: string; efforts?: Effort[] }

export function useModels(runtime: string, connectionId: string | null): OfferedModel[] | null {
  const path = `/models?runtime=${encodeURIComponent(runtime)}&connection=${encodeURIComponent(connectionId ?? '')}`;
  const [models, setModels] = useState<OfferedModel[] | null>(null);
  const [asked, setAsked] = useState(path);
  if (asked !== path) { setAsked(path); setModels(null); }
  useEffect(() => {
    let current = true;
    api<OfferedModel[]>(path).then((list) => { if (current) setModels(list); }).catch(() => { if (current) setModels([]); });
    return () => { current = false; };
  }, [path]);
  return models;
}

export function modelOptions(models: OfferedModel[], chosen: string, emptyLabel: string): { value: string; label: string }[] {
  return [{ value: '', label: emptyLabel }, ...models.map((x) => ({ value: x.id, label: x.name })), ...(chosen && !models.some((x) => x.id === chosen) ? [{ value: chosen, label: chosen }] : [])];
}

export function useModelNames(runtime: string, connectionId: string | null = null): Record<string, string> {
  const models = useModels(runtime, connectionId);
  return Object.fromEntries((models ?? []).flatMap((one) => [[one.id, one.name], ...(one.resolves ? [[one.resolves, one.name]] : [])]));
}
