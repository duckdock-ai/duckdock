import { Text } from '@astryxdesign/core/Text';
import { Blob, lookOf } from './Blob';
import { pointMark } from '../platform/AgentPointer';
import { AgentForm } from './AgentForm';
import { usePages } from '../platform/ChatContext';
import type { Mentions } from '../knowledge/KnowledgeEditor';
import { pageLink } from '../../../server/src/knowledge/links.shared';
import { taskRoute, type Agent, type State, type Task } from '../platform/api';
import { Button } from '@astryxdesign/core/Button';
import { useT } from '../platform/i18n';
import { useEffect } from 'react';
import { draftAt, useDraft, useDraftEnd } from '../platform/drafts';
import { NEW_ITEM } from '../../../server/src/platform/draft.shared';

interface Props {
  projectId?: string;
  state: State; tasks: Task[]; notify: (m: string) => void;
  picked: string | null; onPick: (id: string) => void;
  onOpenTask: (id: string) => void;
  onOpenFlow: (flow: string | null, from: string) => void;
  onAsk?: (text: string) => void;
}

const NEW = NEW_ITEM;

const placesOf = (agent: Agent, state: State) => state.pipelines.flatMap((p) => { const steps = p.stages.filter((s) => s.agent_id === agent.id).map((s) => s.name); return steps.length ? [{ id: p.id, name: p.name, steps }] : []; });
const workOf = (agent: Agent, tasks: Task[], state: State) => tasks.filter((x) => x.status === 'running' && taskRoute(x, state).agent?.id === agent.id);

type Standing = 'busy' | 'free' | 'unplaced';
const standingOf = (work: Task[], places: unknown[]): Standing => (work.length ? 'busy' : places.length ? 'free' : 'unplaced');

function AgentFacts({ agent, state, tasks, onOpenTask, onOpenFlow }: Pick<Props, 'state' | 'tasks' | 'onOpenTask' | 'onOpenFlow'> & { agent: Agent }) {
  const t = useT();
  const work = workOf(agent, tasks, state);
  const places = placesOf(agent, state);
  return (
    <>
      <Text type="supporting" color="secondary" maxLines={1}>{`${agent.runtime} · ${agent.model || t.agents.modelDefault}`}</Text>
      <div className="agent-facts">
        {work.length === 0 && <span className="agent-fact">{t.agents.free}</span>}
        {work.map((x) => (
          <button key={x.id} type="button" className="agent-fact busy" title={taskRoute(x, state).stage?.name} onClick={() => onOpenTask(x.id)}><span className="agent-state busy" /><span>{x.title}</span></button>
        ))}
        {places.map((p) => (
          <button key={p.id} type="button" className="agent-fact" title={t.agents.placeHint(p.name, p.steps.join(', '))} onClick={() => onOpenFlow(p.id, agent.name)}><span className="agent-fact-flow">{p.name}</span><span>{p.steps.join(' · ')}</span></button>
        ))}
        {places.length === 0 && <button type="button" className="agent-fact unplaced" title={t.agents.placesNone} onClick={() => onOpenFlow(null, agent.name)}>{t.agents.unplaced}</button>}
      </div>
    </>
  );
}

const PAGES_SHOWN = 8;
const LIST_BLOB = 40;

export function Agents({ state, tasks, projectId, picked, onPick, onOpenTask, onOpenFlow, onAsk, notify }: Props) {
  const pages = usePages(projectId ?? '');
  const mentions: Mentions = { find: (query) => pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase())).slice(0, PAGES_SHOWN).map((p) => ({ title: p.title, group: '', href: pageLink(projectId ?? '', p.id) })) };
  const t = useT();
  const id = picked === NEW ? null : (state.agents.find((a) => a.id === picked) ?? state.agents[0])?.id ?? null;
  const setId = (next: string | null) => onPick(next ?? NEW);
  const agent = state.agents.find((a) => a.id === id) ?? null;
  const draft = draftAt(useDraft(), 'agents', picked);
  const ended = useDraftEnd();
  useEffect(() => { if (ended?.saved && ended.place?.view === 'agents' && ended.place.item === NEW && picked === NEW) onPick(ended.saved); }, [ended, picked, onPick]);
  return (
    <div className="agents">
      <nav className="side-list agents-list" aria-label={t.agents.listAria}>
        <div className="side-title"><h1 className="grow">{t.agents.title}</h1><Button variant={id === null ? 'secondary' : 'ghost'} size="sm" label={t.agents.newAgent} onClick={() => setId(null)} /></div>
        {state.agents.map((a) => {
          const busy = workOf(a, tasks, state);
          const standing = standingOf(busy, placesOf(a, state));
          return (
            <button key={a.id} type="button" {...pointMark('agent', a.id)} className={a.id === id ? 'active' : ''} aria-current={a.id === id ? 'true' : undefined} onClick={() => setId(a.id)}>
              <Blob look={lookOf(a)} size={LIST_BLOB} busy={standing === 'busy'} />
              <span className="agents-name"><Text weight="medium" maxLines={1}>{a.name}</Text>
              <Text type="supporting" color="secondary" maxLines={1}>{standing === 'busy' ? (busy.length === 1 ? busy[0]?.title : t.agents.busy(busy.length)) : standing === 'free' ? t.agents.free : t.agents.unplaced}</Text></span>
            </button>
          );
        })}
      </nav>
      <div className="agents-card">
        <AgentForm key={`${id ?? NEW}:${draft?.draft.id ?? ''}`} agent={agent} draft={draft} onAsk={onAsk} mentions={projectId ? mentions : undefined} page={agent ? <AgentFacts agent={agent} state={state} tasks={tasks} onOpenTask={onOpenTask} onOpenFlow={onOpenFlow} /> : null} runtimes={state.runtimes} connections={state.connections} notify={notify} onSaved={(a) => setId(a.id)} onDeleted={() => setId(state.agents.find((a) => a.id !== id)?.id ?? null)} />
      </div>
    </div>
  );
}
