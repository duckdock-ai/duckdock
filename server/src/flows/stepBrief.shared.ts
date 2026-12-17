export const BRIEF_EVENT = 'brief';
export interface StepBrief { step: string; context: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function briefOf(detail: string | null | undefined): StepBrief | null {
  let raw: unknown;
  try { raw = JSON.parse(detail || 'null'); } catch { return null; }
  if (!isRecord(raw)) return null;
  return { step: typeof raw.step === 'string' ? raw.step : '', context: typeof raw.context === 'string' ? raw.context : '' };
}

export const briefDetail = (brief: StepBrief): string => JSON.stringify(brief);
