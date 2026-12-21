import { isFinished, isMoving } from '../../../server/src/shapes/progress.shared';
import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { api, type Project, type Task } from '../platform/api';
import { areaOf } from '../../../server/src/models/codeMap.shared';
import { FINDING, type Finding, type FindingKind, type ProjectGraph } from '../../../server/src/models/codeGraph.shared';
import { useT, type Dict } from '../platform/i18n';
import { ModelChart } from './ModelChart';
import { AREA, CLOSED, ProjectCanvas, type MapView } from './ProjectCanvas';
import { TourPanel, useTour } from './mapTourPanel';
import { useCharts } from './charts';
import { DIAGRAM, drawDiagram, useMapStatus, type DiagramKind, type MapStatus } from './projectMap';
import { MAP_STATUS } from '../../../server/src/map/mapShapes.shared';

interface Props { project: Project; tasks: Task[]; onOpenTask: (id: string) => void; onOpenFile: (file: string) => void; onOpenPage: (id: string) => void; notify: (m: string) => void }

function Sketch() {
  return (
    <svg className="review-sketch" viewBox="0 0 240 132" aria-hidden="true">
      <rect className="frame" x="1" y="1" width="238" height="130" rx="14" />
      <rect className="area" x="14" y="16" width="128" height="102" rx="10" />
      <rect className="area" x="154" y="16" width="72" height="102" rx="10" />
      <rect className="one" x="28" y="30" width="60" height="22" rx="7" /><rect className="two" x="60" y="82" width="68" height="22" rx="7" />
      <rect className="three" x="166" y="30" width="48" height="22" rx="7" /><rect className="bad" x="166" y="82" width="48" height="22" rx="7" />
      <path className="line" d="M58 52v14a8 8 0 0 0 8 8h20a8 8 0 0 1 8 8M190 52v30" />
    </svg>
  );
}

function useProjectGraph(projectId: string, version: string | null): ProjectGraph | null | undefined {
  const [got, setGot] = useState<{ of: string; at: string; graph: ProjectGraph | null } | null>(null);
  useEffect(() => {
    if (version === null) return undefined;
    let current = true;
    api<ProjectGraph>(`/projects/${projectId}/code-graph`).then((graph) => { if (current) setGot({ of: projectId, at: version, graph }); }).catch(() => { if (current) setGot({ of: projectId, at: version, graph: null }); });
    return () => { current = false; };
  }, [projectId, version]);
  return got?.of === projectId ? got.graph : undefined;
}

const SHORT_HEAD = 7;
const PERCENT = 100;
function statusLine(t: Dict, status: MapStatus | null): string {
  if (!status) return '';
  const head = status.head.slice(0, SHORT_HEAD);
  if (status.building) return [head && t.review.mapAt(head), status.building.of ? t.review.mapBuilding(Math.round((status.building.done / status.building.of) * PERCENT)) : t.review.mapStarting].filter(Boolean).join(' · ');
  if (status.state === MAP_STATUS.failed) return t.review.mapFailed(status.last_error, head);
  const parts = [t.review.mapAt(head), status.behind > 0 ? t.review.mapBehind(status.behind) : t.review.mapFresh];
  if (status.unread_total && status.state === MAP_STATUS.partial) parts.push(t.review.mapPartial(status.unread_total));
  return parts.join(' · ');
}

function MapState({ status, onRebuild, onDraw }: { status: MapStatus | null; onRebuild: () => void; onDraw: () => void }) {
  const t = useT();
  if (!status?.head && !status?.building) return null;
  return (
    <div className="map-state" role="status">
      <span title={status.unread.map((one) => `${one.file} (${one.reason})`).join('\n') || undefined}><Text type="supporting" color="secondary">{statusLine(t, status)}</Text></span>
      <div className="map-state-acts">
        <Button variant="ghost" size="sm" label={t.review.mapRebuild} isDisabled={!!status.building} onClick={onRebuild} />
        <Button variant="ghost" size="sm" label={t.review.mapDrawAreas} isDisabled={!status.head} onClick={onDraw} />
      </div>
    </div>
  );
}

const SEPARATOR = '#';
const AREAS = new Set<FindingKind>([FINDING.loop, FINDING.ring, FINDING.upside]);
const fileOf = (id: string) => id.slice(0, Math.max(id.lastIndexOf(SEPARATOR), 0));
const nameOf = (id: string) => id.slice(id.lastIndexOf(SEPARATOR) + 1);

function shownBy(finding: Finding, view: MapView): MapView {
  const [first = '', second = ''] = finding.ids;
  if (AREAS.has(finding.kind)) {
    const opened = new Set(view.opened);
    opened.delete(first);
    opened.delete(second);
    return { opened, picked: AREA + first, aim: AREA + first };
  }
  const file = fileOf(first);
  return { opened: new Set([...view.opened, areaOf(file).id, file]), picked: first, aim: first };
}

function FindingRow({ finding, onShow }: { finding: Finding; onShow: () => void }) {
  const t = useT();
  const [first = '', second = ''] = finding.ids;
  const loop = AREAS.has(finding.kind);
  const more = finding.ids.length - 2;
  const uses = t.review.loopRow(finding.count);
  const lines = t.review.largeRow(finding.count);
  const note: Record<FindingKind, string> = { loop: uses, ring: uses, upside: uses, hub: t.review.hubRow(finding.count), wide: t.review.wideRow(finding.count), unused: finding.tested ? `${lines} · ${t.review.onlyTests}` : lines, large: lines };
  return (
    <button type="button" className="finding" onClick={onShow}>
      <span className="finding-name">{loop ? `${first} → ${second}` : nameOf(first) || t.review.topLevel}</span>
      <span className="finding-note">{note[finding.kind]}</span>
      {!loop && <span className="finding-where">{fileOf(first)}</span>}
      {loop && more > 0 && <span className="finding-where">{t.review.ringRest(more, finding.ids.slice(2).join(', '))}</span>}
    </button>
  );
}

function Findings({ graph, onShow }: { graph: ProjectGraph; onShow: (finding: Finding) => void }) {
  const t = useT();
  const groups: { kind: FindingKind; title: string; about: string }[] = [
    { kind: FINDING.loop, title: t.review.loopTitle, about: t.review.loopAbout },
    { kind: FINDING.ring, title: t.review.ringTitle, about: t.review.ringAbout },
    { kind: FINDING.upside, title: t.review.upsideTitle, about: t.review.upsideAbout },
    { kind: FINDING.hub, title: t.review.hubTitle, about: t.review.hubAbout },
    { kind: FINDING.wide, title: t.review.wideTitle, about: t.review.wideAbout },
    { kind: FINDING.unused, title: t.review.unusedTitle, about: t.review.unusedAbout },
    { kind: FINDING.large, title: t.review.largeTitle, about: t.review.largeAbout },
  ];
  return (
    <aside className="review-findings" aria-label={t.review.findings}>
      <Text weight="semibold">{t.review.findings}</Text>
      {!graph.findings.length && <Text color="secondary">{t.review.findNone}</Text>}
      {groups.map((group) => {
        const rows = graph.findings.filter((finding) => finding.kind === group.kind);
        if (!rows.length) return null;
        return (
          <section key={group.kind} className={`finding-group ${group.kind}`}>
            <header><Text weight="semibold">{group.title}</Text><span className="finding-count">{rows.length + graph.hidden[group.kind]}</span></header>
            <Text type="supporting" color="secondary">{group.about}</Text>
            {rows.map((finding) => <FindingRow key={finding.ids.join(' ')} finding={finding} onShow={() => onShow(finding)} />)}
            {graph.hidden[group.kind] > 0 && <Text type="supporting" color="secondary">{t.review.findMore(graph.hidden[group.kind])}</Text>}
          </section>
        );
      })}
    </aside>
  );
}

function aboutOf(t: Dict, graph: ProjectGraph | null | undefined): string {
  if (graph === undefined) return t.review.mapIntro;
  if (!graph?.analysed) return t.review.mapIntro;
  return t.review.mapCounts(new Set(graph.units.map((unit) => areaOf(unit.file).id)).size, new Set(graph.units.map((unit) => unit.file)).size, graph.units.length);
}

function graphVersion(status: MapStatus | null | undefined): string | null {
  if (status === undefined) return null;
  return status?.building ? '' : `${status?.head ?? ''} ${status?.took_ms ?? 0}`;
}

interface CodeMapProps { projectId: string; projectName: string; notify: (m: string) => void; onOpenFile: (file: string) => void; onOpenPage: (id: string) => void }
function CodeMap({ projectId, projectName, notify, onOpenFile, onOpenPage }: CodeMapProps) {
  const t = useT();
  const { status, rebuild } = useMapStatus(projectId);
  const graph = useProjectGraph(projectId, graphVersion(status));
  const [view, setView] = useState<MapView>(CLOSED);
  const { tourAt, setTourAt, tour, reload, touring } = useTour(projectId);
  const words = { project: projectName, rootFiles: t.review.rootFiles };
  const draw = (kind: DiagramKind, target: string) => { drawDiagram(projectId, kind, target).then((page) => onOpenPage(page.page_id)).catch((e: Error) => notify(e.message)); };
  return (
    <section className="model-chart">
      <header>
        <Text type="large" weight="semibold">{t.review.map}</Text><Text type="supporting" color="secondary">{aboutOf(t, graph)}</Text>
        {graph && graph.missing.length > 0 && <Text type="supporting" color="secondary">{t.review.mapMissing(graph.missing.join(', '))}</Text>}
        <MapState status={status ?? null} onRebuild={() => { rebuild().catch((e: Error) => notify(e.message)); }} onDraw={() => draw(DIAGRAM.areas, '')} />
      </header>
      {graph === undefined && <div className="sc-loading" role="status"><Spinner size="sm" /><Text color="secondary">{t.review.mapReading}</Text></div>}
      {graph && !graph.analysed && (
        <div className="review-none">
          <Text weight="semibold">{t.review.mapNoneTitle}</Text>
          <Text color="secondary">{t.review.mapNoneText}</Text>
        </div>
      )}
      {graph?.analysed && (
        <div className="review-map">
          <ProjectCanvas projectId={projectId} projectName={projectName} graph={graph} view={view} onView={setView} tour={touring} onTour={() => { setTourAt(1); setView(CLOSED); }} onDraw={draw} />
          {tourAt === null
            ? <Findings graph={graph} onShow={(finding) => setView((was) => shownBy(finding, was))} />
            : <TourPanel projectId={projectId} tour={tour} at={tourAt} words={words} onStep={setTourAt} onExit={() => setTourAt(null)} onArea={(area) => setView({ opened: new Set(), picked: null, aim: AREA + area })} onOpen={onOpenFile} onWritten={reload} notify={notify} />}
        </div>
      )}
    </section>
  );
}

function AnalysisRun({ task, bare, onOpenTask }: { task: Task | undefined; bare: boolean; onOpenTask: (id: string) => void }) {
  const t = useT();
  if (!task || task.archived) return null;
  const finished = isFinished(task.status);
  const moving = isMoving(task.status);
  if (finished && !bare) return null;
  return (
    <div className="review-run" role="status">
      {moving && <Spinner size="sm" />}
      <Text>{finished ? t.review.analysed : moving ? t.review.analysing(t.status[task.status].title) : t.review.analysisWaits(t.status[task.status].title)}</Text>
      <span className="spacer" />
      <Button variant="ghost" size="sm" label={t.review.openTask} onClick={() => onOpenTask(task.id)} />
    </div>
  );
}

export function ReviewPage({ project, tasks, onOpenTask, onOpenFile, onOpenPage, notify }: Props) {
  const t = useT();
  const { charts } = useCharts(project.id, notify);
  const [checking, setChecking] = useState(false);
  const fail = (e: Error) => notify(e.message);
  const recheck = () => { setChecking(true); api(`/projects/${project.id}/charts/check`, 'POST', {}).catch(fail).finally(() => setChecking(false)); };
  const analysis = tasks.find((task) => task.id === project.analysis_task);
  const underWay = !!analysis && !analysis.archived && isMoving(analysis.status);
  const analyse = () => { api(`/projects/${project.id}/analyse`, 'POST', {}).catch(fail); };
  return (
    <div className="review-page">
      <header className="review-head"><div><Text type="large" weight="semibold">{t.review.title}</Text><Text color="secondary">{t.review.pageAbout}</Text></div></header>
      <CodeMap key={project.id} projectId={project.id} projectName={project.name} notify={notify} onOpenFile={onOpenFile} onOpenPage={onOpenPage} />
      <header className="review-head">
        <div><Text type="large" weight="semibold">{t.review.models}</Text><Text color="secondary">{t.review.about}</Text></div>
        <span className="spacer" />
        <Button variant="secondary" label={checking ? t.review.checking : t.review.recheck} isDisabled={checking} onClick={recheck} />
        <Button variant="primary" label={t.review.analyse} isDisabled={underWay} onClick={analyse} />
      </header>
      <AnalysisRun task={analysis} bare={charts?.length === 0} onOpenTask={onOpenTask} />
      {charts === null && <Text color="secondary">{t.common.loading}</Text>}
      {charts?.map((chart) => <ModelChart key={chart.id} chart={chart} onOpenTask={onOpenTask} />)}
      {charts?.length === 0 && (
        <div className="review-none">
          <Sketch />
          <Text type="large" weight="semibold">{t.review.emptyTitle}</Text>
          <Text color="secondary">{t.review.emptyText}</Text>
          <Text type="supporting" color="secondary">{t.review.analyseHint}</Text>
        </div>
      )}
    </div>
  );
}
