import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { INTERNET_OFF } from '../../../server/src/agents/internet.shared';
import { TASK_AGENT } from '../../../server/src/shapes/steps.shared';
import { effortOf } from '../../../server/src/platform/effort.shared';
import { agentLine, type Agent, type Runtime } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { parseSkills } from '../platform/SkillPicker';
import { useModels } from '../platform/useModels';
import { Blob, lookOf } from '../agents/Blob';

export const NEW_AGENT = 'new';
const OPTION_BLOB = 20;
const CARD_BLOB = 40;
const SEARCH_FROM = 6;
const firstLine = (text: string) => text.trim().split('\n').find((line) => line.trim()) ?? '';

interface FieldProps { agents: Agent[]; runtimes: Runtime[]; value: string; byTask: boolean; onChange: (id: string) => void; onAgent: (which: string) => void }

export function AgentField({ agents, runtimes, value, byTask, onChange, onAgent }: FieldProps) {
  const t = useT();
  const words = t.flow.ndv;
  const chosen = byTask && value === TASK_AGENT ? TASK_AGENT : agents.find((a) => a.id === value)?.id;
  const options = [
    ...(byTask ? [{ value: TASK_AGENT, label: words.taskAgent, description: words.taskAgentHint, icon: <NavIcon name="agents" /> }, { type: 'divider' as const }] : []),
    ...agents.map((a) => ({ value: a.id, label: a.name, description: agentLine(a, runtimes), icon: <Blob look={lookOf(a)} size={OPTION_BLOB} /> })),
    { type: 'divider' as const },
    { value: NEW_AGENT, label: words.newAgent, icon: <NavIcon name="plus" /> },
  ];
  const pick = (id: string | null | undefined) => { if (!id) return; if (id === NEW_AGENT) onAgent(NEW_AGENT); else onChange(id); };
  return (
    <Selector label={words.agentLabel} description={words.agentHint} isRequired placeholder={words.noAgent} hasSearch={agents.length > SEARCH_FROM} options={options} value={chosen} onChange={pick} status={chosen ? undefined : { type: 'warning', message: words.noAgentWhy }} />
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return <span className="ndv-fact"><small>{label}</small><span>{value}</span></span>;
}

export function AgentSummary({ agent, runtimes, onEdit }: { agent: Agent; runtimes: Runtime[]; onEdit: () => void }) {
  const t = useT();
  const words = t.flow.ndv;
  const models = useModels(agent.runtime, agent.connection_id);
  const model = agent.model ? models?.find((m) => m.id === agent.model)?.name ?? agent.model : t.agents.modelDefault;
  const effort = effortOf(agent.effort);
  const skills = parseSkills(agent.skills);
  const marks = [agent.browser ? words.markBrowser : '', agent.internet === INTERNET_OFF ? words.markOffline : '', agent.read_only === 1 ? words.markReadOnly : ''].filter(Boolean);
  return (
    <section className="ndv-agent" aria-label={agent.name}>
      <header>
        <Blob look={lookOf(agent)} size={CARD_BLOB} />
        <span className="grow">
          <b>{agent.name}</b>
          <small>{agentLine(agent, runtimes)}</small>
        </span>
        <Button variant="secondary" size="sm" icon={<NavIcon name="edit" />} label={words.editAgent} onClick={onEdit} />
      </header>
      <div className="ndv-facts">
        <Fact label={words.agentModel} value={model} />
        <Fact label={words.agentEffort} value={effort ? t.chat.efforts[effort] : t.agents.modelDefault} />
      </div>
      {agent.prompt.trim() && <Text type="supporting" color="secondary" maxLines={2}>{firstLine(agent.prompt)}</Text>}
      {(skills.length > 0 || marks.length > 0) && (
        <span className="reach-chips">
          {skills.map((name) => <span key={name} className="reach-chip"><NavIcon name="star" />{name}</span>)}
          {marks.map((mark) => <span key={mark} className="reach-chip quiet">{mark}</span>)}
        </span>
      )}
    </section>
  );
}
