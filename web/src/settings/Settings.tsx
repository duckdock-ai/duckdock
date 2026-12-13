import { spentOf } from '../platform/PulseNote';
import { AgentsStartSettings } from '../projects/AgentsStart';
import { SaveBar, SettingGroup, SettingRow, SubTabs } from '../platform/SettingRows';
import { SettingsLayout } from './SettingsNav';
import { IntroductionSettings } from './Introduction';
import { showSection } from '../platform/route';
const SETTINGS_SECTIONS: Section[] = ['project', 'general', 'notifications', 'people', 'accounts', 'models'];
const EXTENSIONS: Section[] = ['services', 'skills', 'plugins'];
import { useBranches } from '../platform/useBranches';
import { Pick } from '../platform/Pick';
import { PageIcon } from '../knowledge/PageIcon';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { pointMark } from '../platform/AgentPointer';
import { EnvironmentSettings } from '../projects/Environments';
import { IsolationSettings } from '../projects/Isolation';
import { schemaOf, type Property } from '../platform/props';
import { PropertyEditor } from '../platform/PropertyEditor';
import { ask } from '../platform/confirm';
import { PARTS, type Part } from '../projects/parts';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { PluginsPage } from './PluginsPage';
import { Text } from '@astryxdesign/core/Text';
import { NamedCommandSettings } from '../projects/NamedCommands';
import { settingsParts } from '../platform/settingsParts';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { api, noticeRules, type DesktopUpdatePreferences, type NoticeRules, type Project, type State, STATES, STATUS_COLORS, statusesOf, type ProjectStatus } from '../platform/api';
import { LANGUAGES, useT, type Language } from '../platform/i18n';
import { AccountsPanel } from '../projects/Accounts';
import { PeoplePanel, type Session } from './People.ee';
import { ModelsPanel } from './Models';
import { ServicesPanel } from './Services';
import { SkillsPanel } from './Skills';
import type { Section } from '../platform/route';
import { AboutYou } from './AboutYou';
import { NotificationSettings } from './Notifications';
import { RepositoryFacts } from './RepositoryFacts';
import { CarriedFiles } from '../projects/CarriedFiles';
import { SpendSettings } from '../projects/Spend';
import { Leftovers } from './Leftovers';
import { UpdateSettings } from './Updates';
import { chooseTheme, THEMES, useThemeChoice, type ThemeChoice } from '../platform/theme';
import { extensionOf } from '../../../server/src/platform/screens.shared';

interface Props {
  state: State; project: Project | undefined; section: Section; language: Language;
  onSection: (s: Section) => void; onProject: (id: string) => void; onLanguage: (v: string | null) => void; onClose: () => void; notify: (m: string) => void;
  session: Session; onSession: () => void;
}

export function SettingsPage({ state, project, section, language, session, onSession, onSection, onProject, onLanguage, onClose, notify }: Props) {
  const t = useT();
  const theme = useThemeChoice();
  const titles: Record<Section, string> = { project: t.settings.project, general: t.settings.general, notifications: t.notify.title, people: t.people.title, accounts: t.accounts.title, models: t.settings.models, services: t.services.title, skills: t.settings.skills, plugins: t.plugins.title };
  const pick = (id: Section) => (id === 'project' && project ? onProject(project.id) : SETTINGS_SECTIONS.includes(id) ? onSection(id) : showSection(id));
  const others = state.projects.length > 1 && project;
  return (
    <SettingsLayout current={section} hidden={state.projects.length ? [] : ['project']} flagged={state.connections.some((c) => c.checked && !c.ok) ? ['models'] : []} onPick={pick}>
        <div className="set-page">
          <div className="set-hero">
            <div>
              <h1>{section === 'project' && project ? project.name : titles[section]}</h1>
              <Text color="secondary">{t.settings.leads[section] ?? ''}</Text>
            </div>
            {section === 'project' && others && <Selector label={t.settings.groupProjects} isLabelHidden width={220} value={project.id} onChange={(v) => v && onProject(v)} options={state.projects.map((p) => ({ value: p.id, label: p.name }))} />}
          </div>
          {section === 'project' && <ProjectSettings key={project?.id} project={project} state={state} onClose={onClose} notify={notify} />}
          {section === 'general' && <GeneralSettings language={language} theme={theme} updates={state.desktop_updates} onLanguage={onLanguage} notify={notify} />}
          {section === 'notifications' && <NotificationSettings notify={notify} />}
          {section === 'people' && <PeoplePanel session={session} notify={notify} onSession={onSession} />}
          {section === 'accounts' && <AccountsPanel notify={notify} />}
          {section === 'models' && <ModelsPanel connections={state.connections} agents={state.agents} notify={notify} />}
        </div>
    </SettingsLayout>
  );
}

function GeneralSettings({ language, theme, updates, onLanguage, notify }: { language: Language; theme: ReturnType<typeof useThemeChoice>; updates: DesktopUpdatePreferences; onLanguage: (v: string | null) => void; notify: (m: string) => void }) {
  const t = useT();
  return (
    <>
      <SettingGroup title={t.settings.lookTitle}>
        <SettingRow label={t.app.language} hint={t.settings.languageDescription}><Selector label={t.app.language} isLabelHidden options={LANGUAGES} value={language} onChange={onLanguage} /></SettingRow>
        <SettingRow label={t.settings.theme} hint={t.settings.themeDescription}><Selector label={t.settings.theme} isLabelHidden options={THEMES.map((value) => ({ value, label: t.settings.themes[value] }))} value={theme} onChange={(v) => { if (v) chooseTheme(v as ThemeChoice); }} /></SettingRow>
      </SettingGroup>
      <UpdateSettings preferences={updates} notify={notify} />
      <SettingGroup title={t.settings.leadTitle}>
        <div className="set-free"><AboutYou notify={notify} /></div>
      </SettingGroup>
      <IntroductionSettings notify={notify} />
      <Leftovers notify={notify} />
      <Text type="supporting" color="secondary">{t.settings.dataNote}</Text>
    </>
  );
}

export function CustomizePage({ state, project, section, onSection, notify }: { state: State; project: Project | undefined; section: Section; onSection: (s: Section) => void; notify: (m: string) => void }) {
  const shownSection = extensionOf(section);
  return (
    <SettingsLayout current={shownSection} hidden={project ? [] : ['project']} onPick={(id) => (EXTENSIONS.includes(id) ? onSection(id) : showSection(id))}>
        {shownSection === 'services' && <ServicesPanel connections={state.service_connections} servers={state.tool_servers} pipelines={state.pipelines} notify={notify} />}
        {shownSection === 'skills' && <SkillsPanel project={project} notify={notify} />}
        {shownSection === 'plugins' && <PluginsPage plugins={state.plugins ?? []} servers={state.tool_servers} folder={state.plugins_folder} projectId={project?.id ?? ''} onSkills={() => onSection('skills')} notify={notify} />}
    </SettingsLayout>
  );
}

function ProjectSettings({ project, state, onClose, notify }: { project: Project | undefined; state: State; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  if (!project) return <div className="form-body"><Text color="secondary">{t.settings.noProject}</Text></div>;
  return <ProjectForm key={`${project.slots}:${project.pipeline_id}`} project={project} state={state} onClose={onClose} notify={notify} />;
}

function StatusesEditor({ statuses, onChange }: { statuses: ProjectStatus[]; onChange: (next: ProjectStatus[]) => void }) {
  const t = useT();
  const patchStatus = (i: number, f: Partial<ProjectStatus>) => onChange(statuses.map((s, j) => (j === i ? { ...s, ...f } : s)));
  const moveStatus = (i: number, by: number) => { const next = [...statuses]; const [s] = next.splice(i, 1); if (s) next.splice(i + by, 0, s); onChange(next); };
  return (
    <div className="transfer">
      <Text type="label">{t.settings.statusesTitle}</Text>
      <Text type="supporting" color="secondary">{t.settings.statusesHint}</Text>
      {statuses.map((s, i) => (
        <div key={i} className="status-edit">
          <button type="button" className="status-color" title={t.settings.optionColor} aria-label={t.settings.optionColor} onClick={() => patchStatus(i, { color: STATUS_COLORS[(STATUS_COLORS.indexOf(s.color) + 1) % STATUS_COLORS.length] ?? 'gray' })}><span className={`pip pip-${s.color}`} /></button>
          <input value={s.name} maxLength={40} placeholder={t.settings.statusName} aria-label={t.settings.statusName} onChange={(e) => patchStatus(i, { name: e.target.value })} />
          <Pick label={t.settings.statusState} value={s.state} options={STATES.map((state) => ({ value: state, label: t.status[state].title }))} onChange={(next) => patchStatus(i, { state: STATES.find((state) => state === next) ?? s.state })} />
          <button type="button" disabled={i === 0} onClick={() => moveStatus(i, -1)} aria-label={t.settings.moveUp} title={t.settings.moveUp}>↑</button>
          <button type="button" disabled={i === statuses.length - 1} onClick={() => moveStatus(i, 1)} aria-label={t.settings.moveDown} title={t.settings.moveDown}>↓</button>
          <button type="button" disabled={statuses.filter((x) => x.state === s.state).length < 2} onClick={() => onChange(statuses.filter((_, j) => j !== i))} aria-label={t.common.delete} title={t.common.delete}>×</button>
        </div>
      ))}
      <div><button type="button" className="skill-add" onClick={() => onChange([...statuses, { id: '', name: '', color: 'gray', state: 'running' }])}>+ {t.settings.statusAdd}</button></div>
    </div>
  );
}

function ExportParts({ project }: { project: Project }) {
  const t = useT();
  const [parts, setParts] = useState<Part[]>([...PARTS]);
  return (
    <div className="transfer">
      <Text type="label">{t.settings.exportTitle}</Text>
      <Text type="supporting" color="secondary">{t.settings.exportHint}</Text>
      <div className="row wrap">
        {PARTS.map((p) => (
          <label key={p} className="graph-check"><input type="checkbox" checked={parts.includes(p)} onChange={(e) => setParts(e.target.checked ? [...parts, p] : parts.filter((x) => x !== p))} /> <span>{t.settings.parts[p]}</span></label>
        ))}
        <a className="export-link" href={`/api/projects/${project.id}/export?parts=${parts.join(',')}`} download>{t.settings.exportButton}</a>
      </div>
    </div>
  );
}

function ProjectForm({ project, state, onClose, notify }: { project: Project; state: State; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [name, setName] = useState(project.name);
  const [slots, setSlots] = useState(project.slots);
  const [archiveDays, setArchiveDays] = useState(project.archive_days ?? 0);
  const [rules, setRules] = useState<NoticeRules>(noticeRules(project));
  const [branch, setBranch] = useState(project.base_branch);
  const [pipeline, setPipeline] = useState(project.pipeline_id ?? '');
  const [check, setCheck] = useState(project.check_command);
  const [prepare, setPrepare] = useState(project.prepare_command);
  const [icon, setIcon] = useState(project.icon);
  const { branches } = useBranches(project.id);
  const stored = (() => { try { return JSON.parse(project.links || '[]') as { project_id: string; note: string }[]; } catch { return []; } })();
  const [links, setLinks] = useState(stored);
  const storedProps = schemaOf(project).filter((one) => !one.plugin);
  const pluginProps = schemaOf(project).filter((one) => one.plugin);
  const [props, setProps] = useState<Property[]>(storedProps);
  const storedStatuses = statusesOf(project);
  const [statuses, setStatuses] = useState<ProjectStatus[]>(storedStatuses);
  const dirty = name !== project.name || slots !== project.slots || archiveDays !== (project.archive_days ?? 0) || JSON.stringify(rules) !== JSON.stringify(noticeRules(project)) || branch !== project.base_branch || pipeline !== (project.pipeline_id ?? '') || check !== project.check_command || prepare !== project.prepare_command || icon !== project.icon || JSON.stringify(links) !== JSON.stringify(stored) || JSON.stringify(props) !== JSON.stringify(storedProps) || JSON.stringify(statuses) !== JSON.stringify(storedStatuses);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { name: name.trim(), slots, archive_days: archiveDays, notify: rules, base_branch: branch.trim(), pipeline_id: pipeline || null, check_command: check, prepare_command: prepare, icon, links, properties: props.filter((p) => p.name.trim()), statuses: statuses.filter((s) => s.name.trim()) }).then(() => notify(t.settings.projectSaved)).catch((e) => notify(e.message));
  const remove = async () => {
    if (!await ask(t.settings.removeConfirm(project.name), t.settings.removeProject)) return;
    api(`/projects/${project.id}`, 'DELETE').then(() => { localStorage.removeItem('duckdock.project'); onClose(); window.history.replaceState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); }).catch((e) => notify(e.message));
  };
  const [part, setPart] = useState<ProjectPart>('basics');
  const parts: { id: ProjectPart; label: string }[] = PROJECT_PARTS.map((id) => ({ id, label: t.settings.projectParts[id] }));
  const rulesTable = (
    <div className="rules" style={{ '--rule-channels': state.notice_channels.length } as CSSProperties}>
      <span />
      {state.notice_channels.map((c) => <small key={c}>{t.notices.channels[c] ?? c}</small>)}
      {state.notice_kinds.map((kind) => [
        <span key={kind}>{t.notices.kinds[kind] ?? kind}</span>,
        ...state.notice_channels.map((c) => (
          <Switch key={`${kind}-${c}`} label={`${t.notices.kinds[kind] ?? kind}: ${t.notices.channels[c] ?? c}`} isLabelHidden value={rules[kind]?.[c] === true} onChange={(on) => setRules({ ...rules, [kind]: { ...rules[kind], [c]: on } })} />
        )),
      ])}
    </div>
  );
  const bodies: Record<ProjectPart, () => ReactNode> = {
    basics: () => (
        <SettingGroup>
          <SettingRow label={t.common.name}><div className="project-named"><PageIcon icon={icon} onPick={setIcon} /><TextInput label={t.common.name} isLabelHidden value={name} onChange={setName} /></div></SettingRow>
          <SettingRow label={t.project.slots} hint={t.project.slotsDescription}><div {...pointMark('setting', 'slots')}><NumberInput label={t.project.slots} isLabelHidden value={slots} onChange={setSlots} min={1} max={8} isIntegerOnly hasNumberSteppers /></div></SettingRow>
          <SettingRow label={t.settings.baseBranch} hint={t.settings.baseBranchDescription}><Selector label={t.settings.baseBranch} isLabelHidden value={branch} onChange={(v) => setBranch(v ?? branch)} options={[...new Set([project.base_branch, ...branches])].map((one) => ({ value: one, label: one }))} /></SettingRow>
          <SettingRow label={t.settings.defaultPipeline} hint={t.settings.defaultPipelineDescription}><div {...pointMark('setting', 'pipeline_id')}><Selector label={t.settings.defaultPipeline} isLabelHidden value={pipeline} onChange={(v) => setPipeline(v ?? '')} options={[{ value: '', label: t.settings.noPipeline }, ...state.pipelines.map((p) => ({ value: p.id, label: p.name }))]} /></div></SettingRow>
          <SettingRow label={t.settings.archiveDays} hint={t.settings.archiveDaysHint}><NumberInput label={t.settings.archiveDays} isLabelHidden value={archiveDays} onChange={setArchiveDays} min={0} max={365} isIntegerOnly hasNumberSteppers /></SettingRow>
        </SettingGroup>
      ),
    code: () => (
        <>
          <SettingGroup title={t.settings.projectParts.code}>
            <SettingRow label={t.settings.projectPrepare} hint={t.settings.projectPrepareDescription}><TextInput label={t.settings.projectPrepare} isLabelHidden value={prepare} onChange={setPrepare} placeholder="bun install --frozen-lockfile" /></SettingRow>
            <SettingRow label={t.settings.projectCheck} hint={t.settings.projectCheckDescription}><TextInput label={t.settings.projectCheck} isLabelHidden value={check} onChange={setCheck} placeholder="bun run typecheck && bun test" /></SettingRow>
            <div className="set-free"><RepositoryFacts project={project} draft={{ branch, prepare, check }} branches={branches} onTake={(patch) => { setBranch(patch.branch ?? branch); setPrepare(patch.prepare ?? prepare); setCheck(patch.check ?? check); }} /></div>
          </SettingGroup>
          <div {...pointMark('setting', 'commands')}><NamedCommandSettings project={project} notify={notify} /></div>
          <CarriedFiles project={project} notify={notify} />
        </>
      ),
    access: () => (<><IsolationSettings project={project} notify={notify} /><EnvironmentSettings project={project} state={state} notify={notify} /></>),
    automation: () => (<><AgentsStartSettings project={project} notify={notify} />{settingsParts('automation').map(({ id, component: Part }) => <div key={id} {...pointMark('setting', id)}><Part project={project} state={state} notify={notify} /></div>)}</>),
    spending: () => <SpendSettings project={project} spentToday={(state.spend_today ?? []).filter((a) => a.project_id === project.id).reduce((sum, a) => sum + spentOf(a), 0)} notify={notify} />,
    notices: () => <SettingGroup title={t.notices.rulesTitle} hint={t.notices.rulesHint}><SettingRow label={t.notices.rulesTitle} wide>{rulesTable}</SettingRow></SettingGroup>,
    fields: () => (
        <>
          <StatusesEditor statuses={statuses} onChange={setStatuses} />
          <SettingGroup title={t.settings.propsTitle} hint={t.settings.propsHint}><SettingRow label={t.settings.propsTitle} wide><PropertyEditor props={props} onChange={setProps} flows={state.pipelines} /></SettingRow>{pluginProps.length > 0 && <SettingRow label={t.settings.propsFromPlugins} hint={t.settings.propsFromPluginsHint}><Text>{pluginProps.map((one) => `${one.name} · ${one.plugin}`).join(', ')}</Text></SettingRow>}</SettingGroup>
          <SettingGroup title={t.settings.linksTitle} hint={t.settings.linksHint}><SettingRow label={t.settings.linksTitle} wide><ProjectLinks project={project} state={state} links={links} onChange={setLinks} /></SettingRow></SettingGroup>
        </>
      ),
    data: () => (
        <>
          <Snapshots project={project} notify={notify} />
          <ExportParts project={project} />
          <SettingGroup title={t.settings.dangerTitle}><SettingRow label={t.settings.removeProject} hint={t.settings.removeHint}><Button variant="destructive" label={t.settings.removeProject} onClick={remove} /></SettingRow></SettingGroup>
        </>
      ),
  };
  return (
    <>
      <SubTabs tabs={parts} value={part} onChange={setPart} label={t.settings.project} />
      {bodies[part]()}
      <SaveBar dirty={dirty} canSave={!!name.trim() && !!branch.trim()} label={t.settings.unsaved} saveLabel={t.common.save} onSave={save} />
    </>
  );
}

const PROJECT_PARTS = ['basics', 'code', 'access', 'automation', 'spending', 'notices', 'fields', 'data'] as const;
type ProjectPart = (typeof PROJECT_PARTS)[number];
type Link = { project_id: string; note: string };

function ProjectLinks({ project, state, links, onChange }: { project: Project; state: State; links: Link[]; onChange: (next: Link[]) => void }) {
  const t = useT();
  const free = state.projects.filter((p) => p.id !== project.id && !links.some((l) => l.project_id === p.id));
  return (
    <div className="transfer">
      {links.map((l, i) => (
        <div key={l.project_id} className="link-row">
          <Text weight="medium" maxLines={1}>{state.projects.find((p) => p.id === l.project_id)?.name ?? l.project_id}</Text>
          <input value={l.note} placeholder={t.settings.linkNote} aria-label={t.settings.linkNote} onChange={(e) => onChange(links.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
          <button type="button" onClick={() => onChange(links.filter((_, j) => j !== i))} aria-label={t.common.delete} title={t.common.delete}>×</button>
        </div>
      ))}
      {free.length > 0 && <Selector label={t.settings.linkAdd} isLabelHidden size="sm" width={280} placeholder={t.settings.linkAdd} value={undefined} options={free.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => v && onChange([...links, { project_id: v, note: '' }])} />}
    </div>
  );
}

interface Snapshot { id: string; title: string; taken: number }

function Snapshots({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const [list, setList] = useState<Snapshot[]>([]);
  useEffect(() => { api<Snapshot[]>(`/projects/${project.id}/snapshots`).then(setList).catch(() => setList([])); }, [project.id]);
  if (!list.length) return null;
  const restore = (id: string) => api<{ branch: string }>(`/projects/${project.id}/snapshots/${id}/restore`, 'POST').then((r) => notify(t.settings.snapshotRestored(r.branch))).catch((e: Error) => notify(e.message));
  return (
    <div className="transfer">
      <Text type="label">{t.settings.snapshotsTitle}</Text>
      <Text type="supporting" color="secondary">{t.settings.snapshotsHint}</Text>
      <ul className="snapshots">
        {list.map((s) => (
          <li key={s.id}>
            <span title={s.title}>{s.title}</span>
            <Text type="supporting" color="secondary" hasTabularNumbers>{new Date(s.taken).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
            <Button variant="ghost" size="sm" label={t.settings.snapshotRestore} onClick={() => { void restore(s.id); }} />
          </li>
        ))}
      </ul>
    </div>
  );
}
