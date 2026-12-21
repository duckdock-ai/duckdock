import { useState } from 'react';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import type { State } from '../platform/api';
import { useT } from '../platform/i18n';
import { useAwakeTasks } from '../platform/snoozes';
import { NavIcon } from '../platform/icons';
import { showTaskBeside, type View } from '../platform/route';
import { acrossProjects, shownKind, type ProjectCounts } from '../../../server/src/notify/projectState.shared';
import { ProjectGlyph } from './ProjectGlyph';

const KINDS = ['running', 'waiting', 'stuck'] as const;
type Kind = (typeof KINDS)[number];
const PLACE: Record<Kind, View> = { running: 'live', waiting: 'mine', stuck: 'mine' };
const MAX_TASKS_SHOWN = 6;

interface Props { state: State; me: string | null; onOpen: (project: string, view: View) => void }

export function AcrossProjects({ state, me, onOpen }: Props) {
  const t = useT();
  const words = t.across;
  const [open, setOpen] = useState(false);
  const awake = useAwakeTasks(state.tasks);
  const { total, projects } = acrossProjects(awake, me);
  const shown = KINDS.filter((kind) => total[kind] > 0);
  if (!shown.length) return null;
  const go = (project: string, kind: Kind) => { setOpen(false); onOpen(project, PLACE[kind]); };
  const openTask = (task: string) => { setOpen(false); showTaskBeside(task); };
  const workOf = (project: string) => awake.flatMap((task) => { const kind = task.project_id === project ? shownKind(task, me, 'mine') : null; return kind ? [{ task, kind }] : []; }).sort((a, b) => KINDS.indexOf(b.kind) - KINDS.indexOf(a.kind));
  const nameOf = (id: string) => state.projects.find((p) => p.id === id);
  const list = (
    <div className="across-list">
      <Text type="supporting" weight="semibold" color="secondary">{words.title}</Text>
      <ul>
        {projects.map((counts) => {
          const project = nameOf(counts.project_id);
          return project ? (
            <li key={counts.project_id} className="across-project">
              <div className="across-row">
                <span className="across-name"><ProjectGlyph project={project} /><Text maxLines={1}>{project.name}</Text></span>
                <span className="across-acts">{KINDS.filter((kind) => counts[kind] > 0).map((kind) => <CountButton key={kind} kind={kind} counts={counts} onClick={() => go(counts.project_id, kind)} />)}</span>
              </div>
              <ul className="across-tasks">
                {workOf(counts.project_id).slice(0, MAX_TASKS_SHOWN).map(({ task, kind }) => (
                  <li key={task.id}>
                    <button type="button" className={`across-part ${kind}`} onClick={() => openTask(task.id)}>
                      <span className="across-dot" aria-hidden="true" /><Text maxLines={1}>{task.title}</Text>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ) : null;
        })}
      </ul>
    </div>
  );
  return (
    <Popover content={list} isOpen={open} onOpenChange={setOpen} placement="below" alignment="end">
      <button type="button" className="across-line" aria-label={words.aria(shown.map((kind) => words[kind](total[kind])).join(', '))}>
        {shown.map((kind) => <span key={kind} className={`across-part ${kind}`}><span className="across-dot" aria-hidden="true" /><span className="across-word">{words[kind](total[kind])}</span><span className="across-short" aria-hidden="true">{words.short[kind](total[kind])}</span></span>)}
        <NavIcon name="down" />
      </button>
    </Popover>
  );
}

function CountButton({ kind, counts, onClick }: { kind: Kind; counts: ProjectCounts; onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" className={`across-part ${kind}`} title={t.across.open[kind]} onClick={onClick}>
      <span className="across-dot" aria-hidden="true" />{t.across[kind](counts[kind])}
    </button>
  );
}
