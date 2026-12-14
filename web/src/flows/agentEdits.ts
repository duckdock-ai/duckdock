import { useEffect, useRef, useState } from 'react';
import type { Pipeline } from '../platform/api';
import { isStage, toFlow } from './Flow';
import { replay, type Frame } from './flowGraph';
import { useT, type Dict } from '../platform/i18n';
import { pointAt } from '../platform/AgentPointer';
import type { FlowEditor } from './useFlowEditor';
import { SAVE_FIELD } from '../../../server/src/platform/draft.shared';
import { stepDwell, type Owned } from '../platform/drafts';

const FLOW_EDIT = 'duckdock-flow-edit';
interface FlowEdit { by: string; pipeline: Pipeline; was: Pipeline | null; draft?: boolean }
let waiting: FlowEdit | null = null;
let drafting = false;
export function flowEdited(edit: FlowEdit) { waiting = edit; window.dispatchEvent(new Event(FLOW_EDIT)); }
const ACTS = { added: 'creates', changed: 'changes', linked: 'changes', removed: 'removes' } as const;

export interface AgentEdit { text: string; live: boolean }
const WAIT_MS = 2600;

function showDraft(editor: FlowEditor, pipeline: Pipeline) {
  editor.show(toFlow(pipeline), []);
  editor.setName(pipeline.name);
  editor.setMaxLoops(pipeline.max_loops);
}

const isPipeline = (value: unknown): value is Pipeline => !!value && typeof value === 'object' && 'stages' in value && Array.isArray(value.stages) && 'edges' in value && Array.isArray(value.edges) && 'name' in value && typeof value.name === 'string';

export function useFlowDraft(editor: FlowEditor, draft: Owned | null) {
  const t = useT();
  const now = useRef({ editor, t });
  useEffect(() => { now.current = { editor, t }; });
  const id = draft?.draft.id;
  const shows = draft?.item.shows;
  useEffect(() => {
    if (!id || !isPipeline(shows)) return undefined;
    const { editor: ed, t: words } = now.current;
    flowEdited({ by: words.chat.agent, pipeline: shows, was: ed.saved ?? null, draft: true });
    return () => {
      if (!drafting) return;
      drafting = false;
      const { editor: left } = now.current;
      left.open(left.saved);
    };
  }, [id, shows]);
}

const said = (t: Dict, by: string, f: Frame) => ({ added: t.pipelines.agentAdds(by, f.name), changed: t.pipelines.agentChanges(by, f.name), linked: t.pipelines.agentLinks(by), removed: t.pipelines.agentRemoves(by) })[f.what];

export function useAgentEdits(editor: FlowEditor, notify: (m: string) => void) {
  const t = useT();
  const [shown, setShown] = useState<AgentEdit | null>(null);
  const now = useRef({ editor, t, notify });
  useEffect(() => { now.current = { editor, t, notify }; });
  useEffect(() => {
    let playing = 0;
    const onEdit = () => {
      if (!waiting) return;
      const { by, pipeline, was, draft } = waiting;
      waiting = null;
      const { editor: ed, t: words, notify: tell } = now.current;
      playing += 1;
      const mine = playing;
      const live = (work: () => void) => () => { if (mine === playing) work(); };
      if (drafting && !draft) { drafting = false; ed.open(pipeline); setShown(null); return; }
      if (ed.dirty && !drafting) { tell(words.pipelines.agentChangedKept(by, pipeline.name)); return; }
      drafting = !!draft;
      const start = was ?? { ...pipeline, stages: [], edges: [], layout: { steps: {}, bends: {} } };
      ed.open(start);
      const { frames, added, changed, removed } = replay(toFlow(start), toFlow(pipeline));
      const finish = live(() => {
        if (draft) { showDraft(now.current.editor, pipeline); setShown({ text: words.drafts.shows(by), live: false }); return; }
        now.current.editor.open(pipeline);
        setShown(frames.length ? { text: words.pipelines.agentDone(by, added, changed, removed), live: false } : null);
      });
      let near: string | undefined;
      frames.forEach((frame, i) => {
        near = frame.touched[0] ?? near ?? frame.diagram.nodes.find(isStage)?.id;
        const show = live(() => { now.current.editor.show(frame.diagram, frame.touched); setShown({ text: said(words, by, frame), live: true }); if (i === frames.length - 1 && !draft) finish(); });
        if (near) pointAt({ kind: 'step', id: near, act: ACTS[frame.what], text: said(words, by, frame), dwell: stepDwell, go: show, after: show });
        else show();
      });
      if (draft) pointAt({ kind: 'field', id: SAVE_FIELD, act: 'writes', text: words.pointer.waits(by), dwell: WAIT_MS, go: finish, after: finish });
      else if (!frames.length) finish();
    };
    window.addEventListener(FLOW_EDIT, onEdit);
    onEdit();
    return () => { window.removeEventListener(FLOW_EDIT, onEdit); playing += 1; };
  }, []);
  return { shown, dismiss: () => setShown(null) };
}
