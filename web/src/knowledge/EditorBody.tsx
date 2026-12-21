import { useDark } from '../platform/theme';
import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { FormattingToolbar, FormattingToolbarController, SuggestionMenuController, getDefaultReactSlashMenuItems, getFormattingToolbarItems, useCreateBlockNote } from '@blocknote/react';
import { filterSuggestionItems } from '@blocknote/core';
import { FormulaButton, blocksFromMarkdown, formulaItems, insertFormula, knowledgeSchema, turnTypedFormula } from './formulaBlocks';
import { AssistBox, AssistButton, type AssistTarget } from './Assist';
import { BlockNoteView } from '@blocknote/mantine';
import { en } from '@blocknote/core/locales';
import { useT } from '../platform/i18n';
import { api } from '../platform/api';
import '@blocknote/mantine/style.css';
import { preserve, type Baseline } from './preserve';
import { typedText, type EditorHandle, type TypedText } from './typedText';

const SAVE_DELAY_MS = 700;

async function uploadPicture(file: File, notify: (message: string) => void): Promise<string> {
  const data = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });
  try {
    return (await api<{ url: string }>('/files', 'POST', { type: file.type, data })).url;
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e));
    throw e;
  }
}
const ASSIST_WIDTH = 560;
const ASSIST_MIN_WIDTH = 280;
const ASSIST_EDGE = 8;
const ASSIST_BELOW = 8;
const ASSIST_ROOM = 320;
export interface LinkTarget { title: string; group: string; href: string }
export interface Mentions { find: (query: string) => LinkTarget[]; create?: (title: string) => Promise<LinkTarget | null> }
const TEXT_BLOCKS = ['paragraph', 'heading', 'bulletListItem', 'numberedListItem', 'checkListItem', 'quote'];

export function EditorBody({ value, onChange, onDirty = () => {}, compact = false, flat = false, focused = false, mentions, notify, handle }: { mentions?: Mentions; value: string; onChange: (markdown: string) => void; onDirty?: (dirty: boolean) => void; compact?: boolean; flat?: boolean; focused?: boolean; notify: (message: string) => void; handle?: Ref<EditorHandle> }) {
  const dark = useDark();
  const t = useT();
  const editor = useCreateBlockNote({ schema: knowledgeSchema, dictionary: en, uploadFile: (file) => uploadPicture(file, latest.current.notify) }, []);
  const base = useRef<Baseline>({ original: '', rendered: '' });
  const emitted = useRef<string | null>(null);
  const loading = useRef(false);
  const latest = useRef({ onChange, onDirty, notify });
  useEffect(() => { latest.current = { onChange, onDirty, notify }; });
  const typed = useRef<TypedText | null>(null);
  useEffect(() => {
    const own = typedText({
      read: () => preserve(base.current, editor.blocksToMarkdownLossy(editor.document)).split(`${location.origin}/p/`).join('/p/'),
      unchanged: (markdown) => markdown === base.current.original,
      emit: (markdown) => { emitted.current = markdown; latest.current.onChange(markdown); },
      settle: () => latest.current.onDirty(false),
      later: (run) => { const timer = setTimeout(run, SAVE_DELAY_MS); return () => clearTimeout(timer); },
    });
    typed.current = own;
    return () => { if (own.pending()) own.flush(); };
  }, [editor]);
  const pending = () => typed.current?.pending() === true;
  const flushNow = () => typed.current?.flush() ?? '';
  useImperativeHandle(handle, () => ({ flush: () => (typed.current ? typed.current.flush() : value) }), [value]);
  useEffect(() => { if (focused) editor.focus(); }, [editor, focused]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const mine = emitted.current !== null && value === emitted.current;
      if (!mine) {
        if (pending()) return;
        loading.current = true;
        const blocks = await blocksFromMarkdown(editor, value);
        if (!alive) return;
        editor.replaceBlocks(editor.document, blocks);
        loading.current = false;
      }
      base.current = { original: value, rendered: await editor.blocksToMarkdownLossy(editor.document) };
      if (!pending()) latest.current.onDirty(false);
    })();
    return () => { alive = false; };
  }, [value, editor]);

  const link = (to: LinkTarget) => editor.insertInlineContent([{ type: 'link', href: to.href, content: to.title }, ' ']);
  const mentionItems = async (query: string) => {
    const words = query.trim();
    const found = mentions?.find(words) ?? [];
    const create = mentions?.create;
    const fresh = create && words && !found.some((f) => f.title.toLowerCase() === words.toLowerCase())
      ? [{ title: t.editor.createPage(words), group: t.editor.createGroup, onItemClick: () => { void create(words).then((made) => { if (made) link(made); }); } }] : [];
    return [...found.map((f) => ({ title: f.title, group: f.group, onItemClick: () => link(f) })), ...fresh];
  };

  const [assist, setAssist] = useState<AssistTarget | null>(null);
  const place = useRef<{ from: number; to: number; plain: string; blocks: string[] }>({ from: 0, to: 0, plain: '', blocks: [] });
  const startAssist = async () => {
    const { from, to } = editor.prosemirrorState.selection;
    if (from === to) return;
    const blocks = editor.getSelection()?.blocks ?? [];
    const plain = editor.prosemirrorState.doc.textBetween(from, to, '\n');
    const markdown = blocks.length > 1 || blocks.some((b) => !TEXT_BLOCKS.includes(b.type));
    const text = markdown ? await editor.blocksToMarkdownLossy(blocks) : plain;
    if (!text.trim()) return;
    place.current = { from, to, plain, blocks: blocks.map((b) => b.id) };
    const outline = editor.document.filter((b) => b.type === 'heading').map((b) => `${'#'.repeat(Number((b.props as { level?: number }).level ?? 1))} ${Array.isArray(b.content) ? b.content.map((c) => ('text' in c ? c.text : '')).join('') : ''}`).join('\n');
    const end = editor.prosemirrorView.coordsAtPos(to);
    const frame = editor.domElement?.getBoundingClientRect() ?? { left: end.left, width: ASSIST_WIDTH };
    const width = Math.min(ASSIST_WIDTH, Math.max(ASSIST_MIN_WIDTH, frame.width));
    setAssist({ text, markdown, outline, at: { width, left: Math.max(ASSIST_EDGE, Math.min(frame.left, window.innerWidth - width - ASSIST_EDGE)), top: Math.max(ASSIST_EDGE, Math.min(end.bottom + ASSIST_BELOW, window.innerHeight - ASSIST_ROOM)) } });
  };
  const acceptAssist = async (result: string): Promise<string | null> => {
    const { from, to, plain, blocks } = place.current;
    if (assist?.markdown) {
      if (!blocks.every((id) => editor.getBlock(id))) return t.editor.assistMoved;
      editor.replaceBlocks(blocks, await blocksFromMarkdown(editor, result));
    } else {
      const doc = editor.prosemirrorState.doc;
      if (to > doc.content.size || doc.textBetween(from, to, '\n') !== plain) return t.editor.assistMoved;
      editor.transact((tr) => { tr.insertText(result, from, to); });
    }
    return null;
  };


  return (
    <>
    <BlockNoteView
      editor={editor}
      formattingToolbar={false}
      slashMenu={false}
      theme={dark ? 'dark' : 'light'}
      className={`knowledge-editor${compact ? ' compact' : ''}${flat ? ' flat' : ''}`}
      style={{ '--tip-add': JSON.stringify(t.editor.tipAdd), '--tip-drag': `"${t.editor.tipDrag.join('\\a ')}"`, '--tip-close': JSON.stringify(t.editor.tipClose) } as CSSProperties}
      onChange={() => {
        if (loading.current) return;
        turnTypedFormula(editor);
        latest.current.onDirty(true);
        typed.current?.typed();
      }}
      onBlur={() => { if (pending()) flushNow(); }}
    >
      <FormattingToolbarController formattingToolbar={() => <FormattingToolbar>{[...getFormattingToolbarItems(), <FormulaButton key="formula" onClick={() => insertFormula(editor)} />, <AssistButton key="assist" onClick={() => void startAssist()} />]}</FormattingToolbar>} />
      <SuggestionMenuController triggerCharacter="/" getItems={async (query) => filterSuggestionItems([...getDefaultReactSlashMenuItems(editor), ...formulaItems(editor, t.editor)], query)} />
      {mentions && <SuggestionMenuController triggerCharacter="@" getItems={mentionItems} />}
    </BlockNoteView>
    {assist && <AssistBox target={assist} onAccept={acceptAssist} onClose={() => setAssist(null)} />}
    </>
  );
}
