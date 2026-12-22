import type { Dict } from '../platform/i18n';
import { stepNow, type RunningStep } from './stepNow';

export const stepNowSaid = (t: Dict, step: RunningStep): string => stepNow({ commands: t.drafts.commands, tools: t.chat.stepNow, command: t.chat.stepNowCommand, other: t.chat.stepNowOther }, step);
