import { addChat, lastChatOf, setChatOutcome, setChatText } from '../db.js';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { saveFile, type Picture } from '../platform/files.js';
import { planOf, planText } from '../agents/plan.shared.js';
import { isPlanRead, PLAN_CHANGES, PLAN_TOOLS, plannedBy, type PlanCall } from '../agents/plan.js';

const TOOL_INPUT_CHARS = 300;
const STEP_OUTPUT_CHARS = 4000;
const STEP_PICTURES_KEPT = 4;
export const ASK_TOOL = 'ask_person';
const HIDDEN_TOOLS = new Set(['ToolSearch', ASK_TOOL, ...PLAN_TOOLS.filter(isPlanRead)]);

function planBoard(projectId: string, conversationId: string) {
  let items = planOf(lastChatOf(conversationId, 'plan')?.text ?? '');
  let line: number | null = null;
  return (call: PlanCall) => {
    const next = plannedBy(items, call);
    if (planText(next) === planText(items) && (line !== null || !next.length)) return;
    items = next;
    if (line === null) line = addChat(projectId, 'plan', planText(items), { conversationId })?.id ?? null;
    else setChatText(line, planText(items));
  };
}

interface Open { line: number | null; name: string; input: unknown; started: number }
interface Call { id: string; name: string; input: unknown }
interface Result { id: string; ok: boolean; output: string; data: unknown; images: Picture[] }
const pictureKept = (picture: Picture): string[] => { try { return [saveFile(picture.type, picture.data)]; } catch { return []; } };
export function turnSteps(projectId: string, conversationId: string, say: (role: 'tool', text: string) => { id: number } | undefined) {
  const open = new Map<string, Open>();
  const plan = planBoard(projectId, conversationId);
  return {
    started(block: Call): boolean {
      const name = block.name.replace(DUCKDOCK_TOOL, '');
      if (HIDDEN_TOOLS.has(name)) return false;
      const planned = PLAN_CHANGES.includes(name);
      const line = planned ? null : say('tool', `${name} ${JSON.stringify(block.input).slice(0, TOOL_INPUT_CHARS)}`)?.id ?? null;
      open.set(block.id, { line, name, input: block.input, started: Date.now() });
      return !planned;
    },
    ended({ id, ok, output: said, data, images }: Result) {
      const step = open.get(id);
      if (step === undefined) return;
      open.delete(id);
      if (step.line === null) { if (ok) plan({ name: step.name, input: step.input, result: data }); return; }
      const ms = Date.now() - step.started;
      const output = redacted(said);
      const pictures = images.slice(0, STEP_PICTURES_KEPT).flatMap(pictureKept);
      setChatOutcome(step.line, JSON.stringify({ ok, ms, output: output.slice(0, STEP_OUTPUT_CHARS), cut: Math.max(0, output.length - STEP_OUTPUT_CHARS), ...(pictures.length ? { images: pictures } : {}) }));
      announce({ type: 'chat_step', project_id: projectId, conversation_id: conversationId, line: step.line, ok, ms });
    },
  };
}
