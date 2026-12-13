import { useEffect, useRef } from 'react';
import { autocompletion, startCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorState, type Extension, RangeSetBuilder } from '@codemirror/state';
import { Decoration, dropCursor, EditorView, keymap, placeholder as placeholderText, tooltips, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import type { ValueSection } from './StepValues';

const OPEN = '{{';
const COMPLETIONS_CLASS = 'expr-completions';
const CLOSE = '}}';
const PLACES = /\{\{[^{}]*(\}\}|$)/g;
const TYPED = /\{\{[^{}]*/;
const known = Decoration.mark({ class: 'cm-place known' });
const unknown = Decoration.mark({ class: 'cm-place unknown' });

export type KnownPlace = (place: string) => boolean;
const tidy = (place: string) => place.replace(/\s+/g, '');

function placesOf(view: EditorView, isKnown: KnownPlace): DecorationSet {
  const marks = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    for (const found of text.matchAll(PLACES)) {
      const start = from + (found.index ?? 0);
      const whole = found[0];
      if (!whole.length) continue;
      marks.add(start, start + whole.length, whole.endsWith(CLOSE) && isKnown(tidy(whole)) ? known : unknown);
    }
  }
  return marks.finish();
}

function placeMarks(isKnown: () => KnownPlace): Extension {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = placesOf(view, isKnown()); }
    update(update: ViewUpdate) { if (update.docChanged || update.viewportChanged) this.decorations = placesOf(update.view, isKnown()); }
  }, { decorations: (plugin) => plugin.decorations });
}

function completions(sections: () => ValueSection[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(TYPED);
    if (!typed) return null;
    const from = typed.from + OPEN.length;
    const options: Completion[] = sections().flatMap((section) => section.items.map((item) => ({
      label: item.label, detail: item.place, section: section.title,
      apply: (view: EditorView, _picked: Completion, start: number, end: number) => {
        const closing = view.state.sliceDoc(end, end + CLOSE.length) === CLOSE ? CLOSE.length : 0;
        view.dispatch({ changes: { from: start - OPEN.length, to: end + closing, insert: item.place }, selection: { anchor: start - OPEN.length + item.place.length } });
      },
    })));
    return { from, options };
  };
}

const closePlace = EditorView.inputHandler.of((view, from, to, text) => {
  if (text === '}' && from === to && view.state.sliceDoc(from, from + 1) === '}') { view.dispatch({ selection: { anchor: from + 1 } }); return true; }
  if (text !== '{' || view.state.sliceDoc(from - 1, from) !== '{') return false;
  view.dispatch({ changes: { from, to, insert: `{${CLOSE}` }, selection: { anchor: from + 1 } });
  startCompletion(view);
  return true;
});

const PANEL = '.step-panel';
function spaceOf(view: EditorView): { left: number; right: number; top: number; bottom: number } {
  const panel = view.dom.closest(PANEL)?.getBoundingClientRect();
  return { left: panel?.left ?? 0, right: panel?.right ?? document.documentElement.clientWidth, top: 0, bottom: document.documentElement.clientHeight };
}

const oneLine = EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > 1 ? [] : tr));

interface Props { value: string; onChange: (value: string) => void; sections: ValueSection[]; isKnown: KnownPlace; label: string; placeholder?: string | undefined; long?: boolean | undefined }

export function ExpressionEditor({ value, onChange, sections, isKnown, label, placeholder, long }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, sections, isKnown });
  const first = useRef(value);
  useEffect(() => { latest.current = { onChange, sections, isKnown }; });
  useEffect(() => {
    if (!host.current) return undefined;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: first.current,
        extensions: [
          history(), keymap.of([...defaultKeymap, ...historyKeymap]), dropCursor(), closePlace,
          autocompletion({ override: [completions(() => latest.current.sections)], icons: false, tooltipClass: () => COMPLETIONS_CLASS }), tooltips({ parent: document.body, tooltipSpace: spaceOf }),
          placeMarks(() => latest.current.isKnown), EditorView.lineWrapping,
          ...(long ? [] : [oneLine]), ...(placeholder ? [placeholderText(placeholder)] : []),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((update) => { if (update.docChanged) latest.current.onChange(update.state.doc.toString()); }),
        ],
      }),
    });
    view.current = editor;
    return () => { editor.destroy(); view.current = null; };
  }, [label, long, placeholder]);
  useEffect(() => {
    const editor = view.current;
    if (!editor || editor.state.doc.toString() === value) return;
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
  }, [value]);
  return <div className={`expr-editor${long ? ' long' : ''}`} ref={host} />;
}
