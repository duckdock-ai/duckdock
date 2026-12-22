import { weightedSpent, weightedCount } from '../platform/PulseNote';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { ISOLATION_OFF } from '../projects/Isolation';
import { AGENTS_START_ON } from '../projects/AgentsStart';
import { AgentsStartSettings } from '../projects/AgentsStart';
import { TaskCopies } from '../projects/TaskCopies';
import { RepoSettingsTrust } from '../projects/RepoSettings';
import { SaveBar, SettingDisclosure, SettingGroup, SettingRow } from '../platform/SettingRows';
import { SettingsFrame, SettingsHome, useLanding, type Crumb, type HomeGroup, type SearchEntry } from '../platform/SettingsFrame';
import { APP_GROUPS, PART_ICONS, PROJECT_GROUPS, PROJECT_PARTS, PROJECTS_ROWS, SECTION_ICONS, SETTING_MARKS, partOf, sectionTitle, type ProjectPart } from './settingsPlaces';
import { IntroductionSettings } from './Introduction';
import { StartAtLoginSettings } from './StartAtLogin';
import { showView, showProjectSettings, showSection, showSettingsHome, showSettingsPlace, SETTINGS_HOME, type Place } from '../platform/route';
import { useBranches } from '../platform/useBranches';
import { PageIcon } from '../knowledge/PageIcon';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { pointMark } from '../platform/AgentPointer';
import { EnvironmentSettings } from '../projects/Environments';
import { IsolationSettings } from '../projects/Isolation';
import { ProjectPlace } from '../projects/ProjectPlace';
import { schemaOf, valuesOf, type Property } from '../platform/props';
import { PropertyEditor } from '../platform/PropertyEditor';
import { StatusesEditor } from './StatusesEditor';
import { StatusRules } from '../platform/StatusRules';
import { ask } from '../platform/confirm';
import { PARTS, type Part } from '../projects/parts';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { PluginsPage } from './PluginsPage';
import { Text } from '@astryxdesign/core/Text';
import { NamedCommandSettings } from '../projects/NamedCommands';
import { settingsParts } from '../platform/settingsParts';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { api, services, noticeRules, type DesktopUpdatePreferences, type KeptSetting, type NoticeRules, type PlaceShown, type Project, type State, statusesOf, type ProjectStatus } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { chooseDraftPace, DRAFT_PACES, usePaceChoice } from '../platform/drafts';
import { AccountsPanel } from '../projects/Accounts';
import { PeoplePanel, type Session } from './People.ee';
import { ModelsPanel } from './Models';
import { PermissionsPanel } from './Permissions';
import { ServicesPanel } from './Services';
import { SkillPage, SkillsPanel } from './Skills';
import { ConnectionPage } from './ConnectionPage';
import type { Section } from '../platform/route';
import { AboutYou } from './AboutYou';
import { ApiTokens } from './ApiTokens';
import { NotificationSettings } from './Notifications';
import { RepositoryFacts } from './RepositoryFacts';
import { CarriedFiles } from '../projects/CarriedFiles';
import { ProcessFile } from '../projects/ProcessFile';
import { SpendSettings } from '../projects/Spend';
import { Leftovers } from './Leftovers';
import { Trash } from './Trash';
import { UpdateSettings } from './Updates';
import { MachineSettings } from './MachineSettings';
import { PlacesSettings } from './PlacesSettings';
import { useDesktopUpdates } from '../platform/desktop';
import { chooseTheme, THEMES, useThemeChoice, type ThemeChoice } from '../platform/theme';
import { EXTENSIONS, extensionOf } from '../../../server/src/platform/screens.shared';
import { KnowledgeSettings, knowledgePartOf } from './KnowledgeSettings';

type Open = (section: Section, part: ProjectPart | null) => void;
interface Props {
  state: State; project: Project | undefined; section: Place; item: string | null;
  onOpen: (section: Place, item: string | null) => void; onProject: (id: string) => void; onClose: () => void; notify: (m: string) => void;
  session: Session; onSession: () => void;
}

const isExtension = (section: Section) => EXTENSIONS.some((one) => one === section);

function settingsEntries(t: Dict, state: State, project: Project | undefined, open: Open, onProject: (id: string) => void): SearchEntry[] {
  const projectContext = (part?: ProjectPart) => (part ? `${t.settings.projectSettings} › ${t.settings.projectParts[part]}` : t.settings.projectSettings);
  const sections = APP_GROUPS.flatMap((group) => (group.sections === PROJECTS_ROWS ? [] : group.sections));
  return [
    ...sections.map((section) => ({ key: `section:${section}`, label: sectionTitle(t, section), context: t.settings.title, open: () => open(section, null) })),
    ...state.projects.map((one) => ({ key: `project:${one.id}`, label: one.name, context: t.settings.projectSettings, open: () => onProject(one.id) })),
    ...(project ? PROJECT_PARTS.map((part) => ({ key: `part:${part}`, label: t.settings.projectParts[part], context: projectContext(), open: () => open('project', part) })) : []),
    ...SETTING_MARKS.filter((one) => project || one.section !== 'project').map((one) => ({ key: `mark:${one.mark}`, label: one.label(t), context: one.section === 'project' ? projectContext(one.part) : sectionTitle(t, one.section), mark: one.mark, ...(one.words ? { words: one.words(t) } : {}), open: () => open(one.section, one.part ?? null) })),
  ];
}

export const settingsAnywhere = (t: Dict, state: State, project: Project | undefined): SearchEntry[] => settingsEntries(t, state, project, (to, part) => (isExtension(to) ? showSection(to) : showSettingsPlace(to, part)), showProjectSettings);

export function SettingsPage({ state, project, section, item, session, onSession, onOpen, onProject, onClose, notify }: Props) {
  const t = useT();
  const theme = useThemeChoice();
  useLanding(`${section}:${item ?? ''}`);
  const open: Open = (to, part) => (isExtension(to) ? showSection(to) : onOpen(to, part));
  const search = settingsEntries(t, state, project, open, onProject);
  const home: Crumb = { label: t.settings.title, open: () => onOpen(SETTINGS_HOME, null) };
  if (section === SETTINGS_HOME) {
    return <SettingsFrame trail={[]} title={t.settings.title} lead={t.settings.homeLead} search={search}><AppHome state={state} open={open} onProject={onProject} /></SettingsFrame>;
  }
  if (section === 'project') {
    if (!project) return <SettingsFrame trail={[home, { label: t.settings.projectSettings }]} title={t.settings.projectSettings} search={search}><Text color="secondary">{t.settings.noProject}</Text></SettingsFrame>;
    return <ProjectForm key={`${project.id}:${project.slots}:${project.pipeline_id}`} project={project} state={state} part={partOf(item)} home={home} search={search} open={open} onProject={onProject} onClose={onClose} notify={notify} />;
  }
  if (section === 'knowledge') {
    const part = knowledgePartOf(item);
    const top: Crumb = { label: sectionTitle(t, section), open: () => onOpen(section, null) };
    return (
      <SettingsFrame trail={part ? [home, top, { label: t.settings.knowledge[part].name }] : [home, { label: top.label }]} title={part ? t.settings.knowledge[part].name : top.label} lead={part ? '' : t.settings.leads[section] ?? ''} search={search}>
        <KnowledgeSettings key={part ?? ''} part={part} onPart={(next) => onOpen(section, next)} notify={notify} />
      </SettingsFrame>
    );
  }
  return (
    <SettingsFrame trail={[home, { label: sectionTitle(t, section) }]} title={sectionTitle(t, section)} lead={t.settings.leads[section] ?? ''} search={search}>
      {section === 'general' && <GeneralSettings theme={theme} updates={state.desktop_updates} places={state.places ?? []} notify={notify} />}
      {section === 'notifications' && <NotificationSettings state={state} notify={notify} />}
      {section === 'people' && <PeoplePanel session={session} notify={notify} onSession={onSession} />}
      {section === 'accounts' && <><AccountsPanel notify={notify} /><ApiTokens notify={notify} /></>}
      {section === 'models' && <ModelsPanel connections={state.connections} agents={state.agents} lead={state.lead_place} runtimes={state.runtimes} notify={notify} />}
      {section === 'permissions' && <PermissionsPanel project={project} focus={item} notify={notify} />}
      {section === 'trash' && <Trash notify={notify} />}
    </SettingsFrame>
  );
}

function VersionNote({ open }: { open: Open }) {
  const t = useT();
  const desktop = useDesktopUpdates();
  if (!desktop?.version) return null;
  const { state } = desktop;
  const fresh = state.kind === 'available' || state.kind === 'ready' ? state.version : null;
  return (
    <>
      <Text type="supporting" color="secondary" hasTabularNumbers>{t.settings.versionLine(desktop.version)}</Text>
      {fresh && <Button variant="ghost" size="sm" label={t.settings.updateReady(fresh)} onClick={() => open('general', null)} />}
    </>
  );
}

function AppHome({ state, open, onProject }: { state: State; open: Open; onProject: (id: string) => void }) {
  const t = useT();
  const broken = state.connections.some((c) => c.checked && !c.ok);
  const meta: Partial<Record<Section, ReactNode>> = {
    models: broken ? <StatusDot variant="error" label={t.connections.failed} /> : undefined,
  };
  const groups: HomeGroup[] = APP_GROUPS.map((group) => ({
    key: group.id, title: t.settings.appGroups[group.id].title, hint: t.settings.appGroups[group.id].hint,
    rows: group.sections === PROJECTS_ROWS
      ? state.projects.map((one) => ({ key: one.id, icon: SECTION_ICONS.project, title: one.name, hint: one.repo_path, meta: one.base_branch, open: () => onProject(one.id) }))
      : group.sections.map((section) => ({ key: section, icon: SECTION_ICONS[section], title: sectionTitle(t, section), hint: t.settings.sectionHints[section] ?? '', meta: meta[section], open: () => open(section, null) })),
  }));
  return <SettingsHome groups={groups} lead={<KeptSettings kept={state.kept_settings ?? []} />} footer={<VersionNote open={open} />} />;
}

function KeptSettings({ kept }: { kept: KeptSetting[] }) {
  const t = useT();
  if (!kept.length) return null;
  return (
    <Banner status="warning" title={t.settings.keptTitle(kept.length)} description={t.settings.keptLead} collapsible={false}>
      <ul className="set-kept">{kept.map((one) => <li key={one.key}><Text type="supporting">{t.settings.keptLine(one.key, one.kept, one.value)}</Text></li>)}</ul>
    </Banner>
  );
}

function DraftPaceChoice() {
  const t = useT();
  const pace = usePaceChoice();
  return <Selector label={t.drafts.pace} isLabelHidden options={DRAFT_PACES.map((value) => ({ value, label: t.drafts.paces[value] }))} value={pace} onChange={(v) => { const chosen = DRAFT_PACES.find((one) => one === v); if (chosen) chooseDraftPace(chosen); }} />;
}

function GeneralSettings({ theme, updates, places, notify }: { theme: ReturnType<typeof useThemeChoice>; updates: DesktopUpdatePreferences; places: PlaceShown[]; notify: (m: string) => void }) {
  const t = useT();
  return (
    <>
      <SettingGroup title={t.settings.lookTitle}>
        <SettingRow mark="draft_pace" label={t.drafts.pace} hint={t.drafts.paceHint}><DraftPaceChoice /></SettingRow>
        <SettingRow mark="theme" label={t.settings.theme} hint={t.settings.themeDescription}><Selector label={t.settings.theme} isLabelHidden options={THEMES.map((value) => ({ value, label: t.settings.themes[value] }))} value={theme} onChange={(v) => { if (v) chooseTheme(v as ThemeChoice); }} /></SettingRow>
      </SettingGroup>
      <StartAtLoginSettings notify={notify} />
      <UpdateSettings preferences={updates} notify={notify} />
      <PlacesSettings places={places} notify={notify} />
      <SettingGroup title={t.settings.leadTitle} mark="about_you">
        <div className="set-free"><AboutYou notify={notify} /></div>
      </SettingGroup>
      <IntroductionSettings notify={notify} />
      <SettingDisclosure title={t.settings.advanced}>
        <MachineSettings notify={notify} />
        <div {...pointMark('setting', 'leftovers')}><Leftovers notify={notify} /></div>
        <Text type="supporting" color="secondary">{t.settings.dataNote}</Text>
      </SettingDisclosure>
    </>
  );
}

interface CustomizeProps { state: State; project: Project | undefined; section: Place; item: string | null; onItem: (item: string | null) => void; notify: (m: string) => void }
export function CustomizePage({ state, project, section, item, onItem, notify }: CustomizeProps) {
  const t = useT();
  const shownSection = extensionOf(section);
  const title = sectionTitle(t, shownSection);
  const home: Crumb = { label: t.settings.title, open: showSettingsHome };
  const search = settingsAnywhere(t, state, project);
  const back = () => onItem(null);
  const inside = (label: string): Crumb[] => [home, { label: title, open: back }, { label }];
  const connection = shownSection === 'services' && item ? state.service_connections.find((c) => c.id === item) : undefined;
  const spec = connection ? services().find((s) => s.id === connection.service) : undefined;
  if (shownSection === 'skills' && item) return <SkillPage key={item} name={item} project={project} trail={inside(item)} search={search} onBack={back} notify={notify} />;
  if (connection && spec) return <ConnectionPage key={connection.id} spec={spec} connection={connection} connections={state.service_connections} pipelines={state.pipelines} trail={inside(connection.name)} search={search} onClose={back} notify={notify} />;
  return (
    <SettingsFrame trail={[home, { label: title }]} title={title} lead={{ services: t.services.subtitle, plugins: t.pluginsPage.subtitle, skills: '' }[shownSection]} search={search}>
      {shownSection === 'services' && <ServicesPanel connections={state.service_connections} servers={state.tool_servers} onConnection={onItem} notify={notify} />}
      {shownSection === 'skills' && <SkillsPanel project={project} onOpen={onItem} notify={notify} />}
      {shownSection === 'plugins' && <PluginsPage plugins={state.plugins ?? []} servers={state.tool_servers} folder={state.plugins_folder} projectId={project?.id ?? ''} onSkills={() => showSection('skills')} notify={notify} />}
    </SettingsFrame>
  );
}

function ExportParts({ project }: { project: Project }) {
  const t = useT();
  const [parts, setParts] = useState<Part[]>([...PARTS]);
  return (
    <SettingGroup mark="export" title={t.settings.exportTitle} hint={t.settings.exportHint}>
      {PARTS.map((p) => (
        <SettingRow key={p} label={t.settings.parts[p]}><Switch label={t.settings.parts[p]} isLabelHidden value={parts.includes(p)} onChange={(on) => setParts(on ? [...parts, p] : parts.filter((x) => x !== p))} /></SettingRow>
      ))}
      <div className="set-free row end"><a className="export-link" href={`/api/projects/${project.id}/export?parts=${parts.join(',')}`} download>{t.settings.exportButton}</a></div>
    </SettingGroup>
  );
}

interface FormProps { project: Project; state: State; part: ProjectPart | null; home: Crumb; search: SearchEntry[]; open: Open; onProject: (id: string) => void; onClose: () => void; notify: (m: string) => void }
function ProjectForm({ project, state, part, home, search, open, onProject, onClose, notify }: FormProps) {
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
  const projectTasks = state.tasks.filter((task) => task.project_id === project.id);
  const usedBy = (id: string) => t.settings.propUsedBy(projectTasks.filter((task) => valuesOf(task)[id] !== undefined).length);
  const storedStatuses = statusesOf(project);
  const [statuses, setStatuses] = useState<ProjectStatus[]>(storedStatuses);
  const dirty = name !== project.name || slots !== project.slots || archiveDays !== (project.archive_days ?? 0) || JSON.stringify(rules) !== JSON.stringify(noticeRules(project)) || branch !== project.base_branch || pipeline !== (project.pipeline_id ?? '') || check !== project.check_command || prepare !== project.prepare_command || icon !== project.icon || JSON.stringify(links) !== JSON.stringify(stored) || JSON.stringify(props) !== JSON.stringify(storedProps) || JSON.stringify(statuses) !== JSON.stringify(storedStatuses);
  const save = () => api(`/projects/${project.id}`, 'PATCH', { name: name.trim(), slots, archive_days: archiveDays, notify: rules, base_branch: branch.trim(), pipeline_id: pipeline || null, check_command: check, prepare_command: prepare, icon, links, properties: props.filter((p) => p.name.trim()), statuses: statuses.filter((s) => s.name.trim()) }).then(() => notify(t.settings.projectSaved)).catch((e) => notify(e.message));
  const remove = async () => {
    if (!await ask(t.settings.removeConfirm(project.name), t.settings.removeProject)) return;
    api(`/projects/${project.id}`, 'DELETE').then(() => { localStorage.removeItem('duckdock.project'); onClose(); window.history.replaceState(null, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); }).catch((e) => notify(e.message));
  };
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
          <SettingRow mark="name" label={t.common.name}><div className="project-named"><PageIcon icon={icon} onPick={setIcon} /><TextInput label={t.common.name} isLabelHidden value={name} onChange={setName} /></div></SettingRow>
          <SettingRow label={t.project.slots} hint={t.project.slotsDescription}><div {...pointMark('setting', 'slots')}><NumberInput label={t.project.slots} isLabelHidden value={slots} onChange={setSlots} min={1} max={8} isIntegerOnly hasNumberSteppers /></div></SettingRow>
          <SettingRow mark="base_branch" label={t.settings.baseBranch} hint={t.settings.baseBranchDescription}><Selector label={t.settings.baseBranch} isLabelHidden value={branch} onChange={(v) => setBranch(v ?? branch)} options={[...new Set([project.base_branch, ...branches])].map((one) => ({ value: one, label: one }))} /></SettingRow>
          <SettingRow label={t.settings.defaultPipeline} hint={t.settings.defaultPipelineDescription}><div {...pointMark('setting', 'pipeline_id')}><Selector label={t.settings.defaultPipeline} isLabelHidden value={pipeline} onChange={(v) => setPipeline(v ?? '')} options={[{ value: '', label: t.settings.noPipeline }, ...state.pipelines.map((p) => ({ value: p.id, label: p.name }))]} /></div></SettingRow>
          <SettingRow mark="archive_days" label={t.settings.archiveDays} hint={t.settings.archiveDaysHint}><NumberInput label={t.settings.archiveDays} isLabelHidden value={archiveDays} onChange={setArchiveDays} min={0} max={365} isIntegerOnly hasNumberSteppers /></SettingRow>
        </SettingGroup>
      ),
    code: () => (
        <>
          <SettingGroup>
            <SettingRow mark="prepare_command" label={t.settings.projectPrepare} hint={t.settings.projectPrepareDescription}><TextInput label={t.settings.projectPrepare} isLabelHidden value={prepare} onChange={setPrepare} placeholder="bun install --frozen-lockfile" /></SettingRow>
            <SettingRow mark="check_command" label={t.settings.projectCheck} hint={t.settings.projectCheckDescription}><TextInput label={t.settings.projectCheck} isLabelHidden value={check} onChange={setCheck} placeholder="bun run typecheck && bun test" /></SettingRow>
            <div className="set-free"><RepositoryFacts project={project} draft={{ branch, prepare, check }} branches={branches} onTake={(patch) => { setBranch(patch.branch ?? branch); setPrepare(patch.prepare ?? prepare); setCheck(patch.check ?? check); }} /></div>
          </SettingGroup>
          {settingsParts('code').map(({ id, component: Part }) => <div key={id} {...pointMark('setting', id)}><Part project={project} state={state} notify={notify} /></div>)}
          <div {...pointMark('setting', 'commands')}><NamedCommandSettings project={project} notify={notify} /></div>
          <div {...pointMark('setting', 'carried')}><CarriedFiles project={project} notify={notify} /></div>
        </>
      ),
    access: () => (<><div {...pointMark('setting', 'place_id')}><ProjectPlace project={project} places={state.places ?? []} notify={notify} /></div><div {...pointMark('setting', 'isolation')}><IsolationSettings project={project} systemSandbox={state.system_sandbox !== false} notify={notify} /></div><div {...pointMark('setting', 'repo_settings')}><RepoSettingsTrust project={project} notify={notify} /></div><div {...pointMark('setting', 'environments')}><EnvironmentSettings project={project} state={state} notify={notify} /></div></>),
    automation: () => (<><div {...pointMark('setting', 'agents_start')}><AgentsStartSettings project={project} notify={notify} /></div>{settingsParts('automation').map(({ id, component: Part }) => <div key={id} {...pointMark('setting', id)}><Part project={project} state={state} notify={notify} /></div>)}</>),
    spending: () => <div {...pointMark('setting', 'daily_budget_tokens')}><SpendSettings project={project} spentToday={(state.spend_today ?? []).filter((a) => a.project_id === project.id).reduce((sum, a) => sum + weightedSpent(a), 0)} notify={notify} /></div>,
    notices: () => <SettingGroup mark="notify" title={t.notices.rulesTitle} hint={t.notices.rulesHint}><div className="set-free">{rulesTable}</div></SettingGroup>,
    fields: () => (
        <>
          <div {...pointMark('setting', 'statuses')}><StatusesEditor statuses={statuses} onChange={setStatuses} rules={<StatusRules project={project} state={state} />} /></div>
          <SettingGroup mark="properties" title={t.settings.propsTitle} hint={t.settings.propsHint} more={t.settings.propsMore}><PropertyEditor props={props} onChange={setProps} flows={state.pipelines} usedBy={usedBy} locked={pluginProps} /></SettingGroup>
          <SettingGroup mark="links" title={t.settings.linksTitle} hint={t.settings.linksHint}><div className="set-free"><ProjectLinks project={project} state={state} links={links} onChange={setLinks} /></div></SettingGroup>
        </>
      ),
    data: () => (
        <>
          <TaskCopies project={project} notify={notify} />
          <Snapshots project={project} notify={notify} />
          <ProcessFile project={project} notify={notify} />
          <ExportParts project={project} />
          <SettingGroup mark="remove" title={t.settings.dangerTitle}><SettingRow label={t.settings.removeProject} hint={t.settings.removeHint}><Button variant="destructive" label={t.settings.removeProject} onClick={remove} /></SettingRow></SettingGroup>
        </>
      ),
  };
  const projectHome: Crumb = { label: t.settings.projectSettings, open: () => open('project', null) };
  const others = state.projects.length > 1 ? <Selector label={t.settings.groupProjects} isLabelHidden width={220} value={project.id} onChange={(v) => v && onProject(v)} options={state.projects.map((p) => ({ value: p.id, label: p.name }))} /> : undefined;
  const saveBar = <SaveBar dirty={dirty} canSave={!!name.trim() && !!branch.trim()} label={t.settings.unsaved} saveLabel={t.common.save} onSave={save} />;
  if (!part) {
    return (
      <SettingsFrame trail={[home, { label: t.settings.projectSettings }]} title={project.name} {...projectHero(t, project, state, others)} lead={t.settings.leads.project ?? ''} search={search} footer={saveBar}>
        <ProjectHome project={project} open={open} />
      </SettingsFrame>
    );
  }
  return (
    <SettingsFrame trail={[home, projectHome, { label: t.settings.projectParts[part] }]} title={t.settings.projectParts[part]} lead={t.settings.partHints[part]} search={search} footer={saveBar}>
      {bodies[part]()}
    </SettingsFrame>
  );
}

const projectHero = (t: Dict, project: Project, state: State, others: ReactNode) => ({
  icon: project.icon ? <span className="set-hero-glyph" aria-hidden="true">{project.icon}</span> : undefined,
  badge: <ProjectBadge project={project} state={state} />,
  aside: <span className="agent-actions">{others}<Button variant="primary" size="sm" label={t.settings.openBoard} onClick={() => showView('board')} /></span>,
});

function ProjectBadge({ project, state }: { project: Project; state: State }) {
  const t = useT();
  const running = state.tasks.filter((task) => task.project_id === project.id && task.status === 'running').length;
  return <Badge variant={running ? 'info' : 'neutral'} label={running ? t.settings.runningNow(running) : t.settings.idleNow} />;
}

function ProjectHome({ project, open }: { project: Project; open: Open }) {
  const t = useT();
  const statuses = statusesOf(project).length;
  const fields = schemaOf(project).length;
  const meta: Partial<Record<ProjectPart, ReactNode>> = {
    basics: t.settings.basicsMeta(project.base_branch, project.slots),
    code: project.check_command ? <code>{project.check_command}</code> : undefined,
    access: project.isolation === ISOLATION_OFF ? t.settings.notIsolated : t.settings.isolated,
    automation: project.agents_start === AGENTS_START_ON ? t.settings.startOnTheirOwn : t.settings.startByHand,
    fields: t.settings.fieldsMeta(statuses, fields),
    spending: [project.daily_budget_tokens ? t.settings.dayLimitMeta(weightedCount(t, project.daily_budget_tokens)) : '', project.weekly_budget_tokens ? t.settings.weekLimitMeta(weightedCount(t, project.weekly_budget_tokens)) : ''].filter(Boolean).join(' · ') || t.settings.noLimitMeta,
  };
  const groups: HomeGroup[] = PROJECT_GROUPS.map((group) => ({
    key: group.id, title: t.settings.projectGroups[group.id].title, hint: t.settings.projectGroups[group.id].hint,
    rows: group.parts.map((part) => ({ key: part, icon: PART_ICONS[part], title: t.settings.projectParts[part], hint: t.settings.partHints[part], meta: meta[part], open: () => open('project', part) })),
  }));
  return <SettingsHome groups={groups} />;
}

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
    <SettingGroup mark="snapshots" title={t.settings.snapshotsTitle} hint={t.settings.snapshotsHint}>
      {list.map((s) => (
        <SettingRow key={s.id} label={s.title} hint={new Date(s.taken).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}>
          <Button variant="ghost" size="sm" label={t.settings.snapshotRestore} onClick={() => { void restore(s.id); }} />
        </SettingRow>
      ))}
    </SettingGroup>
  );
}
