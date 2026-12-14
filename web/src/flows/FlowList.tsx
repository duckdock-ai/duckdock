import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, mainWay, type Pipeline, type Project, type Stage, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NEW_FLOW } from './useFlowEditor';
import { stepIcon, stepService } from './Flow';
import { ServiceMark } from '../platform/ServiceIcon';
import { Blob, LeadBlob, LeadRow } from '../agents/Blob';
import { NavIcon } from '../platform/icons';

const byName = (a: Pipeline, b: Pipeline) => a.name.localeCompare(b.name);
const ON_THE_WAY: Task['status'][] = ['ready', 'running', 'review', 'blocked'];



const WAITING_BLOB = 72;
function LeadBuilds({ onOther, onBack }: { onOther: () => void; onBack: () => void }) {
  const t = useT();
  const words = t.pipelines.start.building;
  return (
    <main className="flow-start building">
      <div className="start-page">
        <header><button type="button" className="link" onClick={onBack}>{t.pipelines.start.back}</button></header>
        <section className="lead-builds" role="status">
          <LeadBlob size={WAITING_BLOB} busy chatty="above" />
          <h2>{words.title}</h2>
          <Text color="secondary">{words.about}</Text>
          <ol>{words.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <Button label={words.other} onClick={onOther} />
        </section>
      </div>
    </main>
  );
}

interface Template { key: string; name: string; purpose: string; steps: { type: string; name: string }[] }
function Templates({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [problem, setProblem] = useState('');
  useEffect(() => { command<Template[]>('pipeline.templates').then(setTemplates).catch(() => setTemplates([])); }, []);
  const use = (key: string) => { setProblem(''); command<Pipeline>('pipeline.from_template', { key }).then((made) => onOpen(made.id)).catch((e: Error) => setProblem(e.message)); };
  if (!templates.length) return null;
  return (
    <section className="flow-templates" aria-label={t.pipelines.start.fromTemplate}>
      <Text weight="semibold">{t.pipelines.start.fromTemplate}</Text>
      {templates.map((one) => (
        <button key={one.key} type="button" className="start-row" onClick={() => use(one.key)}>
          <span className="grow"><b>{one.name}</b><small>{one.purpose}</small><small className="flow-template-way">{one.steps.map((step) => step.name).join(' → ')}</small></span>
          <span className="flow-template-use">{t.pipelines.start.use}</span>
        </button>
      ))}
      {problem && <Text color="secondary">{problem}</Text>}
    </section>
  );
}

interface StartProps { onAsk?: (text: string) => void; onOpen: (id: string) => void; onBack: () => void }
function FlowStart({ onAsk, onOpen, onBack }: StartProps) {
  const t = useT();
  return (
    <main className="flow-start choices">
      <div className="start-page">
        <header>
          <button type="button" className="link" onClick={onBack}>{t.pipelines.start.back}</button>
          <h2>{t.pipelines.newPipeline}</h2>
          <Text color="secondary">{t.pipelines.start.about}</Text>
        </header>
        {onAsk && <LeadRow name={t.pipelines.start.withLead.name} about={t.pipelines.start.withLead.about} onClick={() => onAsk(t.pipelines.start.withLead.text)} />}
        <button type="button" className="start-row dashed" onClick={() => onOpen(NEW_FLOW)}>
          <span className="grow"><b>{t.pipelines.newEmpty}</b><small>{t.pipelines.start.emptyAbout}</small></span>
        </button>
        <Templates onOpen={onOpen} />
      </div>
    </main>
  );
}

const CARD_BLOB = 18;
function CardFace({ stage, state }: { stage: Stage; state: State }) {
  const agent = state.agents.find((a) => a.id === stage.agent_id);
  const service = stepService(stage, state.service_connections);
  if (agent) return <Blob look={agent.id} size={CARD_BLOB} />;
  return service?.icon ? <ServiceMark icon={service.icon} name={service.name} /> : <NavIcon name={stepIcon(stage.kind)} />;
}
function WayPreview({ pipeline, state }: { pipeline: Pipeline; state: State }) {
  const t = useT();
  const way = mainWay(pipeline);
  const beside = pipeline.stages.length - way.length;
  if (!way.length) return <span className="flow-card-way empty">{t.pipelines.cardEmpty}</span>;
  return (
    <span className="flow-card-way">
      {way.map((stage, i) => {
        return (
          <span key={stage.id} className="flow-card-step">
            {i > 0 && <span className="flow-card-link" aria-hidden="true" />}
            <span className="flow-card-face"><CardFace stage={stage} state={state} /></span>
            <span className="flow-card-name">{stage.name}</span>
          </span>
        );
      })}
      {beside > 0 && <span className="flow-card-beside">{t.pipelines.cardBeside(beside)}</span>}
    </span>
  );
}

interface CardProps { pipeline: Pipeline; state: State; project: Project | undefined; onOpen: (id: string) => void }
function FlowCard({ pipeline, state, project, onOpen }: CardProps) {
  const t = useT();
  const going = state.tasks.filter((x) => !x.archived && ON_THE_WAY.includes(x.status) && (x.pipeline_id ?? state.projects.find((pr) => pr.id === x.project_id)?.pipeline_id) === pipeline.id).length;
  const version = state.flows?.[pipeline.published_id ?? '']?.n ?? 0;
  const versionText = version ? (pipeline.changed ? t.pipelines.stateDraft(version) : t.pipelines.stateLive(version)) : t.pipelines.listUnpublished;
  return (
    <button type="button" className="flow-card" onClick={() => onOpen(pipeline.id)}>
      <span className="flow-card-head">
        <b>{pipeline.name}</b>
        {project?.pipeline_id === pipeline.id && <Badge variant="info" label={t.pipelines.defaultIn(project.name)} />}
        <span className="spacer" />
        {going > 0 && <Badge variant="warning" label={t.pipelines.cardGoing(going)} />}
        <span className="flow-card-version">{versionText}</span>
      </span>
      {pipeline.purpose && <span className="flow-card-purpose">{pipeline.purpose}</span>}
      <WayPreview pipeline={pipeline} state={state} />
    </button>
  );
}

export function FlowList({ state, project, onOpen, onAsk }: { onAsk?: (text: string) => void; state: State; project?: Project | undefined; onOpen: (id: string) => void }) {
  const t = useT();
  const [starting, setStarting] = useState(false);
  const [knownWhenAsked, setKnownWhenAsked] = useState<string[] | null>(null);
  const built = knownWhenAsked ? state.pipelines.find((p) => !knownWhenAsked.includes(p.id))?.id ?? null : null;
  const arrived = built;
  useEffect(() => { if (arrived) onOpen(arrived); }, [arrived, onOpen]);
  const ask = onAsk && ((text: string) => { setKnownWhenAsked(state.pipelines.map((p) => p.id)); onAsk(text); });
  const leave = () => { setKnownWhenAsked(null); setStarting(false); };
  const listed = useMemo(() => [...state.pipelines].sort((a, b) => Number(project?.pipeline_id === b.id) - Number(project?.pipeline_id === a.id) || byName(a, b)), [state.pipelines, project]);
  if (knownWhenAsked) return <LeadBuilds onOther={() => setKnownWhenAsked(null)} onBack={leave} />;
  if (starting) return <FlowStart onAsk={ask} onOpen={onOpen} onBack={() => setStarting(false)} />;
  return (
    <main className="flow-list">
      <header>
        <Text size="xl" weight="semibold">{t.pipelines.title}</Text>
        <Button variant="primary" label={t.pipelines.newPipeline} onClick={() => setStarting(true)} />
      </header>
      <div className="flow-cards">
        {listed.length === 0 && <Text color="secondary">{t.pipelines.listNone}</Text>}
        {listed.map((p) => <FlowCard key={p.id} pipeline={p} state={state} project={project} onOpen={onOpen} />)}
      </div>
    </main>
  );
}
