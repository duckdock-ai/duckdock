import type { Dict } from '../platform/i18n';
import type { GateWords } from './gateWords';

export const gateWordsOf = (t: Dict): GateWords => ({ says: t.task.gateSays, kinds: t.task.evidenceKinds, operators: t.condition.operators });
