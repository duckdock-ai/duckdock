import { useEffect, useRef, useState } from 'react';
import type { Pipeline } from '../platform/api';
import { toFlow } from './Flow';
import { replay, type Frame } from './flowGraph';
import { useT, type Dict } from '../platform/i18n';
import { pointAt } from '../platform/AgentPointer';
import type { FlowEditor } from './useFlowEditor';

const FLOW_EDIT = 'duckdock-flow-edit';
interface FlowEdit { by: string; pipeline: Pipeline; was: Pipeline | null }
let waiting: FlowEdit | null = null;
export function flowEdited(edit: FlowEdit) { waiting = edit; window.dispatchEvent(new Event(FLOW_EDIT)); }
const STEP_MS = 900;
const ACTS = { added: 'creates', changed: 'changes', linked: 'changes', removed: 'removes' } as const;

export interface AgentEdit { text: string; live: boolean }

const said = (t: Dict, by: string, f: Frame) => ({ added: t.pipelines.agentAdds(by, f.name), changed: t.pipelines.agentChanges(by, f.name), linked: t.pipelines.agentLinks(by), removed: t.pipelines.agentRemoves(by) })[f.what];

export function useAgentEdits(editor: FlowEditor, notify: (m: string) => void) {
  const t = useT();
  const [shown, setShown] = useState<AgentEdit | null>(null);
  const now = useRef({ editor, t, notify });
  useEffect(() => { now.current = { editor, t, notify }; });
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const onEdit = () => {
      if (!waiting) return;
      const { by, pipeline, was } = waiting;
      waiting = null;
      const { editor: ed, t: words, notify: tell } = now.current;
      if (ed.dirty) { tell(words.pipelines.agentChangedKept(by, pipeline.name)); return; }
      clearInterval(timer);
      const start = was ?? { ...pipeline, stages: [], edges: [], layout: { steps: {}, bends: {} } };
      ed.open(start);
      const from = toFlow(start);
      const { frames, added, changed, removed } = replay(from, toFlow(pipeline));
      let at = 0;
      const step = () => {
        const frame = frames[at];
        at += 1;
        if (!frame) {
          clearInterval(timer);
          now.current.editor.open(pipeline);
          setShown(frames.length ? { text: words.pipelines.agentDone(by, added, changed, removed), live: false } : null);
          return;
        }
        now.current.editor.show(frame.diagram, frame.touched);
        const touched = frame.touched[0];
        if (touched) pointAt({ kind: 'step', id: touched, act: ACTS[frame.what], text: said(words, by, frame), dwell: STEP_MS });
        setShown({ text: said(words, by, frame), live: true });
      };
      step();
      if (frames.length) timer = setInterval(step, STEP_MS);
    };
    window.addEventListener(FLOW_EDIT, onEdit);
    onEdit();
    return () => { window.removeEventListener(FLOW_EDIT, onEdit); clearInterval(timer); };
  }, []);
  return { shown, dismiss: () => setShown(null) };
}
