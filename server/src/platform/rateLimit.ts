const MS_IN_SECOND = 1000;

export interface RateLimit { take(key: string, now?: number): number | null }

export function rateLimit(calls: number, windowMs: number): RateLimit {
  const seen = new Map<string, number[]>();
  return {
    take(key, now = Date.now()) {
      const recent = (seen.get(key) ?? []).filter((at) => at > now - windowMs);
      const oldest = recent[0];
      if (recent.length >= calls && oldest !== undefined) {
        seen.set(key, recent);
        return Math.max(1, Math.ceil((oldest + windowMs - now) / MS_IN_SECOND));
      }
      recent.push(now);
      seen.set(key, recent);
      return null;
    },
  };
}
