import { useEffect, useState } from 'react';

const CLOCK_TICK_MS = 5000;

export function useNow(tickMs: number, running = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(timer);
  }, [tickMs, running]);
  return now;
}

export const useClock = (running = true) => useNow(CLOCK_TICK_MS, running);
