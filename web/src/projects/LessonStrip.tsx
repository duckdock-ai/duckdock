import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

export interface LessonPart { title: string; lineRange: [number, number]; explanation: string }
export interface Lesson { file: string; overview: string; sections: LessonPart[]; stale: boolean }
export interface LessonCost { tokens: number; fits: boolean }
export interface LessonRead { lesson: Lesson | null; cost?: LessonCost | null }
export const LESSON_WRITTEN = 'duckdock-lesson';

export function useLesson(projectId: string, file: string): LessonRead | null {
  const [got, setGot] = useState<{ of: string; read: LessonRead } | null>(null);
  const [round, setRound] = useState(0);
  const of = `${projectId} ${file}`;
  useEffect(() => {
    const again = () => setRound((n) => n + 1);
    window.addEventListener(LESSON_WRITTEN, again);
    return () => window.removeEventListener(LESSON_WRITTEN, again);
  }, []);
  useEffect(() => {
    if (!file) return undefined;
    let current = true;
    api<LessonRead>(`/projects/${projectId}/map/lesson?file=${encodeURIComponent(file)}`).then((read) => { if (current) setGot({ of, read }); }).catch(() => { if (current) setGot({ of, read: { lesson: null } }); });
    return () => { current = false; };
  }, [projectId, file, of, round]);
  return file && got?.of === of ? got.read : null;
}

export function LessonStrip({ projectId, path, at, onLines }: { projectId: string; path: string; at: number; onLines: (from: number, to: number) => void }) {
  const t = useT();
  const read = useLesson(projectId, path);
  const [open, setOpen] = useState(false);
  const lesson = read?.lesson;
  if (!lesson) return null;
  return (
    <section className={`lesson-strip${open ? ' open' : ''}`} aria-label={t.code.lesson.title}>
      <button type="button" className="lesson-head" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <NavIcon name={open ? 'down' : 'next'} />
        <Text weight="semibold">{t.code.lesson.title}</Text>
        <Text type="supporting" color="secondary">{t.code.lesson.parts(lesson.sections.length)}</Text>
        {lesson.stale && <Text type="supporting" color="secondary">{t.code.lesson.stale}</Text>}
      </button>
      {open && (
        <div className="lesson-body">
          <Text>{lesson.overview}</Text>
          {!lesson.sections.length && <Text type="supporting" color="secondary">{t.code.lesson.overviewOnly}</Text>}
          <ol className="lesson-parts">
            {lesson.sections.map((part) => {
              const [from, to] = part.lineRange;
              const here = at >= from && at <= to;
              return (
                <li key={`${from}-${to}`} className={here ? 'here' : ''}>
                  <button type="button" className="lesson-part" aria-current={here} onClick={() => onLines(from, to)}>
                    <Text weight="semibold">{part.title}</Text>
                    <Text type="supporting" color="secondary">{t.code.lesson.lines(from, to)}</Text>
                  </button>
                  <Text type="supporting">{part.explanation}</Text>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
