import { jest, setSystemTime } from 'bun:test';

export interface FakeClock { advance: (ms: number) => void; restore: () => void }

export function fakeClock(): FakeClock {
  jest.useFakeTimers();
  return { advance: (ms) => { jest.advanceTimersByTime(ms); }, restore: () => { jest.useRealTimers(); } };
}

export function moveDate(ms: number): void { setSystemTime(new Date(Date.now() + ms)); }
export function realDate(): void { setSystemTime(); }
