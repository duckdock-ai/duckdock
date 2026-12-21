import { z } from 'zod';
import { askService } from '../agents/ask.js';
import { mapFilesAt, mapLessonOf, RUN_KIND, saveMapLesson, type MapLessonRow } from '../db.js';
import { CommandError } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { listOf, readJson } from '../platform/stored.js';
import { serviceRun } from '../settings/config.js';
import { estimateTokens } from './budget.js';
import { blobTexts } from './baseTree.js';

export const LESSON = { maxSections: 10, maxFileTokens: 8000, overviewChars: 1200, titleChars: 80, explanationChars: 1500 } as const;
const LESSON_AGENT = 'Code map lessons';
const LINE_BREAK = '\n';
export const LESSON_SYSTEM = [
  'You write a lesson for one source file so that a person new to the project can read it with guidance.',
  'You are given the path of the file and its text with every line numbered.',
  `Answer with one JSON object and nothing else: {"overview": "...", "sections": [{"title": "...", "lineRange": [start, end], "explanation": "..."}]}.`,
  'overview: two to five sentences on what the file is responsible for and how it fits into the project, judged only from the text.',
  `sections: two to ${LESSON.maxSections} parts in the order of the file (imports, types, constants, one per function or class or group of them); each title has two to six words; lineRange is [first line, last line] of that part, one-based and inclusive, taken from the numbers you were given; parts never overlap; each explanation has two to six sentences on what the code does, why it is written so and what is easy to miss.`,
  'Ground every sentence in the text: name no behaviour, interface or reason that the text does not show.',
].join(' ');

const sectionShape = z.object({ title: z.string().trim().min(1).transform((title) => title.slice(0, LESSON.titleChars)), lineRange: z.tuple([z.number().int(), z.number().int()]), explanation: z.string().trim().min(1).transform((text) => text.slice(0, LESSON.explanationChars)) });
const answerShape = z.object({ overview: z.string().trim().min(1).transform((text) => text.slice(0, LESSON.overviewChars)), sections: listOf(sectionShape).default([]) });
export type LessonSection = z.infer<typeof sectionShape>;
export interface Lesson { overview: string; sections: LessonSection[] }

export function lessonOfAnswer(text: string, lines: number): Lesson | null {
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  const answer = from >= 0 && to > from ? readJson(text.slice(from, to + 1), answerShape) : undefined;
  if (!answer) return null;
  const inside = answer.sections.filter(({ lineRange: [start, end] }) => start >= 1 && start <= end && end <= lines).sort((a, b) => a.lineRange[0] - b.lineRange[0]);
  const sections: LessonSection[] = [];
  for (const section of inside) {
    const last = sections.at(-1);
    if (sections.length < LESSON.maxSections && (!last || section.lineRange[0] > last.lineRange[1])) sections.push(section);
  }
  return { overview: answer.overview, sections };
}

const storedSections = z.array(sectionShape);
export interface LessonAnswer extends Lesson { file: string; stale: boolean; model: string; written_at: number }
export function lessonAnswer(row: MapLessonRow, blob: string): LessonAnswer {
  return { file: row.file, overview: row.overview, sections: readJson(row.sections, storedSections, []), stale: row.blob !== blob, model: row.model, written_at: row.written_at };
}

const numbered = (text: string) => text.split(LINE_BREAK).map((line, at) => `${at + 1}| ${line}`).join(LINE_BREAK);

export async function writeLesson(project: { id: string; repo_path: string }, file: string): Promise<LessonAnswer> {
  const stored = mapFilesAt(project.id, [file])[0];
  if (!stored) throw new CommandError('not_found', m().mapLessonNoFile(file));
  const text = (await blobTexts(project.repo_path, [stored.blob])).get(stored.blob) ?? '';
  if (estimateTokens(text) > LESSON.maxFileTokens) throw new CommandError('invalid', m().mapLessonTooLong(file));
  const lines = text.split(LINE_BREAK).length;
  const { model, connectionId } = serviceRun('mapping');
  const read: { lesson: Lesson | null } = { lesson: null };
  const answer = await askService({ kind: RUN_KIND.mapping, agent: LESSON_AGENT, projectId: project.id }, { system: LESSON_SYSTEM, prompt: `<file path=${JSON.stringify(file)}>\n${numbered(text)}\n</file>`, model, connectionId }, (got) => { read.lesson = lessonOfAnswer(got.text, lines); return read.lesson !== null; });
  const kept = read.lesson;
  if (!kept) throw new CommandError('invalid', m().mapLessonUnreadable);
  const row: MapLessonRow = { project_id: project.id, file, blob: stored.blob, overview: kept.overview, sections: JSON.stringify(kept.sections), model: answer.model, written_at: Date.now() };
  saveMapLesson(row);
  return lessonAnswer(row, stored.blob);
}

export async function lessonCost(project: { id: string; repo_path: string }, file: string): Promise<{ tokens: number; fits: boolean } | null> {
  const stored = mapFilesAt(project.id, [file])[0];
  if (!stored) return null;
  const tokens = estimateTokens((await blobTexts(project.repo_path, [stored.blob])).get(stored.blob) ?? '');
  return { tokens: tokens + estimateTokens(LESSON_SYSTEM), fits: tokens <= LESSON.maxFileTokens };
}

export function readLesson(projectId: string, file: string): LessonAnswer | null {
  const row = mapLessonOf(projectId, file);
  if (!row) return null;
  return lessonAnswer(row, mapFilesAt(projectId, [file])[0]?.blob ?? '');
}
