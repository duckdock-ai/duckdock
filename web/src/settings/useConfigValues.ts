import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { command } from '../platform/api';

interface Stored { key: string; value: string }
type Values = Record<string, string>;

export function useConfigValues(notify: (message: string) => void): [Values, Dispatch<SetStateAction<Values>>] {
  const [values, setValues] = useState<Values>({});
  useEffect(() => { command<Stored[]>('config.get').then((all) => setValues(Object.fromEntries(all.map((one) => [one.key, one.value])))).catch((e: Error) => notify(e.message)); }, [notify]);
  return [values, setValues];
}
