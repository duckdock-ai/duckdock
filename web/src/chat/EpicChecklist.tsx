import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import type { Task } from '../platform/api';
import { epicStep, epicTasks, type EpicStep } from './epicSteps';
import { useT } from '../platform/i18n';
import { showTask } from '../platform/route';

function StepMark({ step }: { step: EpicStep }) {
  if (step === 'running') return <Spinner size="sm" shade="subtle" aria-hidden="true" />;
  if (step === 'done') return <Icon icon="check" size="xsm" color="inherit" />;
  return null;
}

export function EpicChecklist({ epic, tasks }: { epic: Task; tasks: Task[] }) {
  const t = useT();
  const own = epicTasks(epic, tasks);
  if (!own.length) return null;
  const done = own.filter((task) => epicStep(task) === 'done').length;
  return (
    <section className="epic-list" aria-label={t.epicList.label(epic.title)}>
      <header className="epic-list-head">
        <button type="button" className="epic-list-title" onClick={() => showTask(epic.project_id, epic.id)}>{epic.title}</button>
        <span className="epic-list-count">{t.epicList.done(done, own.length)}</span>
      </header>
      <ol className="epic-list-items">
        {own.map((task) => {
          const step = epicStep(task);
          return (
            <li key={task.id} className={`epic-list-item ${step}`}>
              <button type="button" title={`${task.title} · ${t.epicList.states[step]}`} onClick={() => showTask(task.project_id, task.id)}>
                <span className="epic-list-mark" aria-label={t.epicList.states[step]}><StepMark step={step} /></span>
                <span className="epic-list-text">{task.title}</span>
                {step === 'waiting' && <span className="epic-list-note">{t.epicList.states.waiting}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
