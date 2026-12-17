import { byDock } from './performers.shared.js';

const FAIL = 'fail';
const FAILED = 'failed';
export const FIX_OUTPUT_CHARS = 8000;

export interface CheckStep { performer: string; status: string; outcome: string | null; note: string; output: string }

export const fixable = (step: CheckStep): boolean => byDock(step) && (step.outcome === FAIL || step.status === FAILED);

function outputText(output: string): string {
  try {
    const parsed: unknown = JSON.parse(output);
    if (typeof parsed === 'string') return parsed;
    const said = parsed && typeof parsed === 'object' && 'output' in parsed ? parsed.output : undefined;
    return typeof said === 'string' ? said : JSON.stringify(parsed, null, 2);
  } catch { return output; }
}

export function failureOutput(step: CheckStep): string {
  const text = outputText(step.output).trim();
  return text.length > FIX_OUTPUT_CHARS ? text.slice(-FIX_OUTPUT_CHARS) : text;
}
