const POLL_MS = 50;
const NEXT_TURN_MS = 0;
export const SETTLE_WITHIN_MS = 10_000;
export const LATE = 'late';

export async function until<T>(read: () => Promise<T | undefined> | T | undefined, withinMs: number, what: string, everyMs = POLL_MS): Promise<T> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    const got = await read();
    if (got !== undefined) return got;
    await Bun.sleep(everyMs);
  }
  throw new Error(`timed out waiting for ${what}`);
}

export const untilIdle = (busy: () => boolean, what: string, withinMs = SETTLE_WITHIN_MS): Promise<true> => until(() => (busy() ? undefined : true), withinMs, what, NEXT_TURN_MS);

export const nextTurn = (): Promise<void> => Bun.sleep(NEXT_TURN_MS);

export function within<T>(work: Promise<T>, withinMs: number): Promise<T | typeof LATE> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => { timer = setTimeout(() => resolve(LATE), withinMs); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
