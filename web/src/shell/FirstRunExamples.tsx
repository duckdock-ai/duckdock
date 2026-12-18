import type { ReactNode } from 'react';
import { Duck } from '../platform/Duck';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';

export const EXAMPLES = ['lead', 'tasks', 'flows', 'knowledge', 'evals'] as const;
export type Example = (typeof EXAMPLES)[number];
const ROW_STATES = ['running', 'waiting', 'done'] as const;
const PERSON_STEP = 4;
const EVAL_WEEKS = 7;
const REPLY_DUCK = 20;
const STEP_DUCK = 14;

function LeadArt() {
  const words = useT().firstRun.welcome.examples.lead;
  return (
    <div className="intro-art art-chat">
      <p className="art-ask">{words.ask}</p>
      <div className="art-reply">
        <Duck size={REPLY_DUCK} className="art-reply-duck" />
        <p>{words.reply}</p>
      </div>
      <span className="art-card"><NavIcon name="board" />{words.card}<NavIcon name="next" /></span>
    </div>
  );
}

function TasksArt() {
  const words = useT().firstRun.welcome.examples.tasks;
  return (
    <ul className="intro-art art-tasks">
      {words.rows.map((row, n) => (
        <li key={row.title} className={ROW_STATES[n] ?? 'done'}>
          <span className="art-dot" aria-hidden="true" />
          <span className="art-task-title">{row.title}</span>
          <span className="art-task-state">{row.state}</span>
        </li>
      ))}
    </ul>
  );
}

function FlowsArt() {
  const words = useT().firstRun.welcome.examples.flows;
  return (
    <ol className="intro-art art-flow">
      {words.steps.map((step, n) => (
        <li key={step} className={n === PERSON_STEP ? 'person' : ''}>
          <span className="art-step-mark">{n === PERSON_STEP ? <NavIcon name="mine" /> : <Duck size={STEP_DUCK} feet={false} />}</span>
          <span className="art-step-name">{step}</span>
        </li>
      ))}
    </ol>
  );
}

function KnowledgeArt() {
  const words = useT().firstRun.welcome.examples.knowledge;
  return (
    <div className="intro-art art-page">
      <span className="art-page-kind"><NavIcon name="memory" />{words.kind}</span>
      <span className="art-page-title">{words.title}</span>
      <span className="art-page-body">{words.body}</span>
    </div>
  );
}

function EvalsArt() {
  const words = useT().firstRun.welcome.examples.evals;
  return (
    <div className="intro-art art-evals">
      <span className="art-evals-bars" aria-hidden="true">{Array.from({ length: EVAL_WEEKS }, (_, n) => <span key={n} />)}</span>
      <span className="art-evals-text">
        <span className="art-evals-title">{words.title}</span>
        <span className="art-evals-score">{words.score}</span>
        <span className="art-evals-trend"><NavIcon name="up" />{words.trend}</span>
      </span>
    </div>
  );
}

const ART: Record<Example, () => ReactNode> = { lead: LeadArt, tasks: TasksArt, flows: FlowsArt, knowledge: KnowledgeArt, evals: EvalsArt };

export function ExampleArt({ kind }: { kind: Example }) {
  const Art = ART[kind];
  return <Art />;
}

export function ExampleTile({ kind, n }: { kind: Example; n: number }) {
  const words = useT().firstRun.welcome.examples[kind];
  return (
    <li className={`intro-example ex-${kind}`} style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }}>
      <div className="intro-example-art"><ExampleArt kind={kind} /></div>
      <div className="intro-example-text">
        <span className="intro-example-name">{words.name}</span>
        <span className="intro-example-line">{words.line}</span>
      </div>
    </li>
  );
}
