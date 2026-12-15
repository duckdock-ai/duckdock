const HOURS_IN_DAY = 24;
const MINUTES_IN_HOUR = 60;
const TENTHS = 10;

export interface Duration { unit: 'minutes' | 'hours' | 'days'; value: number }

export function durationOf(hours: number): Duration {
  const minutes = Math.max(1, Math.round(hours * MINUTES_IN_HOUR));
  if (minutes < MINUTES_IN_HOUR) return { unit: 'minutes', value: minutes };
  return hours < HOURS_IN_DAY ? { unit: 'hours', value: Math.round(hours) } : { unit: 'days', value: Math.round((hours / HOURS_IN_DAY) * TENTHS) / TENTHS };
}
