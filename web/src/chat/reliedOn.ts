import { outcomeOf } from '../../../server/src/chat/turnParts.shared';
import { stepCallOf } from '../../../server/src/chat/steps.shared';

const READ_TOOL = 'memory_read';
interface Read { id?: unknown }

function readId(input: string): string | null {
  try { const raw: Read = JSON.parse(input); return typeof raw.id === 'string' && raw.id ? raw.id : null; } catch { return null; }
}

export function pagesRead<P extends { id: string }>(lines: { text: string; outcome: string }[], pages: P[]): P[] {
  const ids = lines.flatMap((line) => {
    const call = stepCallOf(line.text);
    const id = call.name === READ_TOOL && outcomeOf(line.outcome)?.ok ? readId(call.input) : null;
    return id ? [id] : [];
  });
  return [...new Set(ids)].flatMap((id) => pages.filter((page) => page.id === id));
}
