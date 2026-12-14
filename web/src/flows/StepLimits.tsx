import type { ReactNode } from 'react';
import { MultiSelector } from '@astryxdesign/core/MultiSelector';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { INTERNET_OFF } from '../../../server/src/agents/internet.shared';
import { MAX_SUBAGENTS } from '../../../server/src/agents/subagents.shared';
import { soloAgent } from '../../../server/src/shapes/performers.shared';
import type { StepLimits } from '../../../server/src/shapes/pipeline.shared';
import { stepType } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { parseSkills, SkillPicker } from '../platform/SkillPicker';
import type { Reach, ReachAgent } from './StepResources';

interface Limited { kind: string; skills?: string[]; limits?: StepLimits }
export interface ReachChange { limits?: StepLimits | undefined; skills?: string[] }
interface Props { step: Limited; agent: ReachAgent | undefined; reach: Reach | undefined; set: (change: ReachChange) => void }

const READ = 'read';
const WRITE = 'write';
const LOCAL = 'local';
const PROJECT = 'project';

const kept = (limits: StepLimits): StepLimits | undefined => (Object.keys(limits).length ? limits : undefined);
function without<K extends keyof StepLimits>(limits: StepLimits, key: K): StepLimits {
  const rest = { ...limits };
  delete rest[key];
  return rest;
}

export const canLimit = (kind: string): boolean => soloAgent(stepType(kind));

function ReachItem({ icon, label, hint, children }: { icon: IconName; label: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <div className="reach-item">
      <span className="reach-name"><NavIcon name={icon} /><span><span>{label}</span>{hint && <small>{hint}</small>}</span></span>
      <span className="reach-control">{children}</span>
    </div>
  );
}

function Fixed({ text }: { text: string }) {
  return <span className="reach-fixed"><Text type="supporting" color="secondary">{text}</Text></span>;
}

type TurnProps = Pick<Props, 'step' | 'agent' | 'reach'> & { turn: (on: boolean) => void };

function FilesItem({ step, agent, reach, turn }: TurnProps) {
  const t = useT();
  const words = t.flow.reach;
  const fixed = stepType(step.kind)?.read_only ? words.filesByType : agent?.read_only === 1 ? words.filesByAgent : '';
  const reads = step.limits?.files === READ;
  const hint = reads && !reach?.isolated ? t.flow.limits.filesIsolates : undefined;
  return (
    <ReachItem icon={fixed || reads ? 'lock' : 'edit'} label={words.files} hint={hint}>
      {fixed
        ? <Fixed text={fixed} />
        : (
          <SegmentedControl size="sm" label={words.files} value={reads ? READ : WRITE} onChange={(v) => turn(v === READ)}>
            <SegmentedControlItem value={WRITE} label={words.writesShort} />
            <SegmentedControlItem value={READ} label={words.readsShort} />
          </SegmentedControl>
        )}
    </ReachItem>
  );
}

function SkillsItem({ step, agent, set }: Pick<Props, 'step' | 'agent' | 'set'>) {
  const t = useT();
  const own = parseSkills(agent?.skills);
  return (
    <ReachItem icon="star" label={t.skills.title} hint={own.length ? t.flow.reach.skillsHint : undefined}>
      {own.length > 0 && <span className="reach-chips" title={t.flow.reach.fromAgent}>{own.map((name) => <span key={name} className="reach-chip">{name}</span>)}</span>}
      <SkillPicker label={t.skills.title} isLabelHidden value={step.skills ?? []} onChange={(names) => set({ skills: names })} />
    </ReachItem>
  );
}

function ToolsItem({ step, reach, set }: Pick<Props, 'step' | 'reach'> & { set: (limits: StepLimits | undefined) => void }) {
  const t = useT();
  const words = t.flow.reach;
  const limits = step.limits ?? {};
  const servers = reach?.tools ?? [];
  const allowed = limits.tools ?? servers.map((s) => s.slug);
  const choose = (next: string[]) => set(kept(next.length === servers.length ? without(limits, 'tools') : { ...limits, tools: next }));
  return (
    <ReachItem icon="tools" label={words.tools}>
      {servers.length
        ? <MultiSelector size="sm" label={words.tools} isLabelHidden triggerDisplay="labels" hasSelectAll selectAllLabel={words.toolsAll} placeholder={words.toolsNone} options={servers.map((s) => ({ value: s.slug, label: s.name }))} value={allowed} onChange={choose} />
        : <Fixed text={words.toolsMissing} />}
    </ReachItem>
  );
}

function NetworkItem({ turn, reach, agent, step }: TurnProps) {
  const t = useT();
  const words = t.flow.reach;
  const wide = !reach ? words.networkProject : !reach.isolated ? words.networkOpen : reach.hosts.length ? words.networkHosts(reach.hosts.join(', ')) : words.networkNoHosts;
  const local = step.limits?.network === LOCAL;
  const hint = local && !reach?.isolated ? t.flow.limits.networkIsolates : !local && reach && !reach.isolated ? words.networkOpenHint : undefined;
  return (
    <ReachItem icon="globe" label={words.network} hint={hint}>
      {agent?.internet === INTERNET_OFF
        ? <Fixed text={words.networkByAgent} />
        : <Selector size="sm" label={words.network} isLabelHidden value={local ? LOCAL : PROJECT} options={[{ value: PROJECT, label: wide }, { value: LOCAL, label: words.networkLocalChoice }]} onChange={(v) => turn(v === LOCAL)} />}
    </ReachItem>
  );
}

const AS_AGENT = 'agent';
function SubagentsItem({ step, agent, set }: Pick<Props, 'step' | 'agent'> & { set: (limits: StepLimits | undefined) => void }) {
  const words = useT().flow.reach;
  const limits = step.limits ?? {};
  const counts = Array.from({ length: MAX_SUBAGENTS + 1 }, (_, n) => n);
  const options = [{ value: AS_AGENT, label: words.subagentsAgent(agent?.subagents ?? 0) }, ...counts.map((n) => ({ value: String(n), label: n ? words.subagentsUpTo(n) : words.subagentsOff }))];
  const choose = (value: string | null) => set(kept(!value || value === AS_AGENT ? without(limits, 'subagents') : { ...limits, subagents: Number(value) }));
  return (
    <ReachItem icon="agents" label={words.subagents}>
      <Selector size="sm" label={words.subagents} isLabelHidden value={limits.subagents === undefined ? AS_AGENT : String(limits.subagents)} options={options} onChange={choose} />
    </ReachItem>
  );
}

export function StepReach({ step, agent, reach, set }: Props) {
  const t = useT();
  const words = t.flow.reach;
  const limits = step.limits ?? {};
  const setLimits = (next: StepLimits | undefined) => set({ limits: next });
  const turn = <K extends keyof StepLimits>(key: K, value: StepLimits[K]) => (on: boolean) => setLimits(kept(on ? { ...limits, [key]: value } : without(limits, key)));
  const readOnly = stepType(step.kind)?.read_only === true || agent?.read_only === 1 || limits.files === READ;
  return (
    <div className="reach-list">
      <FilesItem step={step} agent={agent} reach={reach} turn={turn('files', READ)} />
      <SkillsItem step={step} agent={agent} set={set} />
      <ToolsItem step={step} reach={reach} set={setLimits} />
      <ReachItem icon="browser" label={words.browser}>
        {agent?.browser
          ? <Switch size="sm" label={limits.browser === 'off' ? words.browserStepOff : words.browserStepOn} value={limits.browser !== 'off'} onChange={(on) => turn('browser', 'off')(!on)} />
          : <Fixed text={words.browserMissing} />}
      </ReachItem>
      <NetworkItem step={step} agent={agent} reach={reach} turn={turn('network', LOCAL)} />
      <SubagentsItem step={step} agent={agent} set={setLimits} />
      <ReachItem icon="memory" label={words.knowledge}>
        <Fixed text={readOnly ? words.knowledgeReads : words.knowledgeWrites} />
      </ReachItem>
    </div>
  );
}
