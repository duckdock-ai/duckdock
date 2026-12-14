import { useState, type KeyboardEvent } from 'react';

const KEPT_PROMPTS = 100;
const keyOf = (projectId: string) => `duckdock.prompts.${projectId}`;

function readPrompts(projectId: string): string[] {
  let raw: unknown;
  try { raw = JSON.parse(localStorage.getItem(keyOf(projectId)) ?? '[]'); } catch { return []; }
  return Array.isArray(raw) ? raw.filter((one): one is string => typeof one === 'string') : [];
}

export function keepPrompt(projectId: string, text: string) {
  const said = text.trim();
  if (!said) return;
  const list = readPrompts(projectId).filter((one) => one !== said);
  localStorage.setItem(keyOf(projectId), JSON.stringify([...list, said].slice(-KEPT_PROMPTS)));
}

interface Recall { at: number; text: string }
interface Caret { start: number; end: number }
function editableCaret(el: HTMLElement): Caret | null {
  const picked = window.getSelection();
  if (!picked?.rangeCount) return null;
  const range = picked.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  const before = range.cloneRange();
  before.selectNodeContents(el);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return { start, end: start + range.toString().length };
}
function caretOf(e: KeyboardEvent): Caret | null {
  const { target } = e;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) return { start: target.selectionStart ?? 0, end: target.selectionEnd ?? 0 };
  return target instanceof HTMLElement && target.isContentEditable ? editableCaret(target) : null;
}

export function usePromptHistory(projectId: string, draft: string, setDraft: (text: string) => void) {
  const [recall, setRecall] = useState<Recall | null>(null);
  const live = recall !== null && recall.text === draft ? recall : null;
  const show = (at: number, list: string[]) => {
    const text = list[at] ?? '';
    setRecall(at < list.length ? { at, text } : null);
    setDraft(text);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const caret = caretOf(e);
    if (!caret || caret.start !== caret.end) return;
    const list = readPrompts(projectId);
    const firstLine = !draft.slice(0, caret.start).includes('\n');
    const lastLine = !draft.slice(caret.end).includes('\n');
    if (e.key === 'ArrowUp' && (!draft || (live && firstLine))) {
      const at = (live?.at ?? list.length) - 1;
      if (at < 0) return;
      e.preventDefault();
      show(at, list);
    } else if (e.key === 'ArrowDown' && live && lastLine) {
      e.preventDefault();
      show(live.at + 1, list);
    }
  };
  return { onKey };
}
