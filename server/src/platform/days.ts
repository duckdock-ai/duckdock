export const WEEK_DAYS = 7;
export const midnight = (): number => new Date().setHours(0, 0, 0, 0);
export const weekAgo = (): number => { const day = new Date(midnight()); return day.setDate(day.getDate() - (WEEK_DAYS - 1)); };
