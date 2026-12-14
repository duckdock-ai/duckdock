import { useRef } from 'react';

export const REORDER_HANDLE = { placement: 'start', revealBehavior: 'always' } as const;

export const rowKey = (row: { id: string }, at: number) => row.id || `draft:${at}`;

export function moved<T>(rows: T[], from: number, to: number): T[] {
  const next = [...rows];
  const [row] = next.splice(from, 1);
  if (row === undefined || from < 0) return rows;
  next.splice(to, 0, row);
  return next;
}

export function useFocusNew(count: number) {
  const waiting = useRef<number | null>(null);
  return {
    expect: () => { waiting.current = count; },
    at: (index: number) => (input: HTMLInputElement | null) => {
      if (!input || waiting.current !== index) return;
      waiting.current = null;
      input.focus();
    },
  };
}
