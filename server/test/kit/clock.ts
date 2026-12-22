import { jest } from 'bun:test';

export interface FakeClock { advance: (ms: number) => void; restore: () => void }

export function fakeClock(): FakeClock {
  jest.useFakeTimers();
  return { advance: (ms) => { jest.advanceTimersByTime(ms); }, restore: () => { jest.useRealTimers(); } };
}

export const letTimePass = (ms: number): Promise<void> => Bun.sleep(ms);
