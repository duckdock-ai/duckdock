const POLL_MS = 50;

export async function until<T>(read: () => Promise<T | undefined> | T | undefined, withinMs: number, what: string, everyMs = POLL_MS): Promise<T> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    const got = await read();
    if (got !== undefined) return got;
    await Bun.sleep(everyMs);
  }
  throw new Error(`timed out waiting for ${what}`);
}
