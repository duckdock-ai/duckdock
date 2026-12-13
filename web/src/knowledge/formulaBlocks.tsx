import { createElement, useEffect, useRef, useState } from 'react';
import { BlockNoteSchema, createExtension, defaultBlockSpecs, defaultInlineContentSpecs, insertOrUpdateBlockForSlashMenu, markdownToHTML } from '@blocknote/core';
import { createReactBlockSpec, createReactInlineContentSpec, useComponentsContext } from '@blocknote/react';
import { Formula } from '../platform/Formula';
import { useT } from '../platform/i18n';
import { TEX_ENCODING, liftFormulas, settleFormulas, texOf } from './formulaText';

const EQUATION = 'equation';
const FORMULA = 'formula';
const BLOCK_ROWS = 3;
const LEAF = '￼';
const TYPED = /\$\$([^$\n]+)\$\$$/;
const CENTRED = '-50% 0';
const KATEX_PREFIX = /^KaTeX parse error:\s*/;
const TEX_PROPS = { tex: { default: '' } } as const;

function TexMark({ tex, block }: { tex: string; block: boolean }) {
  return createElement('math', { display: block ? 'block' : 'inline' }, createElement('semantics', null, createElement('annotation', { encoding: TEX_ENCODING }, tex)));
}

interface HostProps { tex: string; block: boolean; onSave: (tex: string) => void; onRemove: () => void; onReturn: () => void }
function TexHost({ tex, block, onSave, onRemove, onReturn }: HostProps) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(tex ? null : '');
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const open = draft !== null;
  useEffect(() => {
    if (!open) return;
    field.current?.focus({ preventScroll: true });
    const box = field.current?.parentElement;
    if (!box) return;
    box.style.translate = CENTRED;
    const room = box.closest('.bn-editor')?.getBoundingClientRect() ?? { left: 0, right: window.innerWidth };
    const at = box.getBoundingClientRect();
    const shift = Math.max(room.left - at.left, 0) + Math.min(room.right - at.right, 0);
    box.style.translate = `calc(-50% + ${shift}px) 0`;
    box.scrollIntoView({ block: 'nearest' });
  }, [open]);
  const shown = draft ?? tex;
  const settled = useRef(false);
  const edit = () => { settled.current = false; setDraft(tex); };
  const close = (back = true) => {
    if (settled.current) return;
    settled.current = true;
    const next = shown.trim();
    setDraft(null);
    if (!next) onRemove();
    else if (next !== tex) onSave(next);
    if (back) onReturn();
  };
  const Tag = block ? 'div' : 'span';
  return (
    <Tag className={`tex ${block ? 'block' : 'inline'}${open ? ' open' : ''}`} contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      <button type="button" className="tex-view" aria-label={t.editor.formulaEdit} onClick={edit}>
        {shown.trim() ? <Formula value={shown} display={block ? 'block' : 'inline'} onError={setProblem} /> : <span className="tex-empty"><span className="tex-chip">TeX</span>{t.editor.formulaEmpty}</span>}
      </button>
      {open && (
        <span className="tex-field" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(false); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); close(); } }}>
          <textarea ref={field} rows={block ? BLOCK_ROWS : 1} value={draft} placeholder={t.editor.formulaPlaceholder} aria-label={t.editor.formula} spellCheck={false} onChange={(e) => setDraft(e.target.value)} />
          {problem && shown.trim() ? <small className="tex-problem">{problem.replace(KATEX_PREFIX, '')}</small> : <span className="tex-gap" />}
          <button type="button" className="tex-done" onClick={() => close()}>{t.editor.formulaDone}<kbd>↵</kbd></button>
        </span>
      )}
    </Tag>
  );
}

const equationBlock = createReactBlockSpec(
  { type: EQUATION, propSchema: TEX_PROPS, content: 'none' },
  {
    render: ({ block, editor }) => <TexHost tex={block.props.tex} block onSave={(tex) => editor.updateBlock(block, { props: { tex } })} onRemove={() => editor.removeBlocks([block])} onReturn={() => editor.focus()} />,
    toExternalHTML: ({ block }) => <TexMark tex={block.props.tex} block />,
    parse: (el) => texOf(el, true),
  },
);

interface Typing { getSelectedText: () => string; insertInlineContent: (content: [{ type: typeof FORMULA; props: { tex: string } }]) => void }
export const insertFormula = (editor: Typing): void => editor.insertInlineContent([{ type: FORMULA, props: { tex: editor.getSelectedText().trim() } }]);

const formulaInline = createReactInlineContentSpec(
  { type: FORMULA, propSchema: TEX_PROPS, content: 'none' },
  {
    render: ({ inlineContent, updateInlineContent, editor, getPos }) => (
      <TexHost
        tex={inlineContent.props.tex} block={false}
        onSave={(tex) => updateInlineContent({ type: FORMULA, props: { tex } })}
        onRemove={() => { const at = getPos(); if (at !== undefined) editor.transact((tr) => tr.delete(at, at + 1)); }}
        onReturn={() => editor.focus()}
      />
    ),
    toExternalHTML: ({ inlineContent }) => <TexMark tex={inlineContent.props.tex} block={false} />,
    parse: (el) => texOf(el, false),
  },
  [createExtension({ key: 'formulaKeys', keyboardShortcuts: { 'Mod-Shift-e': ({ editor }) => { insertFormula(editor); return true; } } })],
);

export const knowledgeSchema = BlockNoteSchema.create({
  blockSpecs: { ...defaultBlockSpecs, [EQUATION]: equationBlock() },
  inlineContentSpecs: { ...defaultInlineContentSpecs, [FORMULA]: formulaInline },
});
export type KnowledgeEditor = typeof knowledgeSchema.BlockNoteEditor;

export function turnTypedFormula(editor: KnowledgeEditor): void {
  const { selection } = editor.prosemirrorState;
  const at = selection.$from;
  const node = editor.pmSchema.nodes[FORMULA];
  if (!selection.empty || !node || !at.parent.isTextblock || at.parent.type.spec.code) return;
  const typed = TYPED.exec(at.parent.textBetween(0, at.parentOffset, undefined, LEAF));
  const tex = typed?.[1]?.trim();
  if (!typed || !tex) return;
  editor.transact((tr) => tr.replaceWith(at.pos - typed[0].length, at.pos, node.create({ tex })));
}

export const blocksFromMarkdown = (editor: KnowledgeEditor, markdown: string) => {
  const lifted = liftFormulas(markdown);
  return editor.tryParseHTMLToBlocks(settleFormulas(markdownToHTML(lifted.text), lifted.formulas));
};

export function formulaItems(editor: KnowledgeEditor, words: { formulaBlock: string; formulaBlockHint: string; formulaInline: string; formulaInlineHint: string }) {
  const group = editor.dictionary.slash_menu.code_block.group;
  const aliases = ['math', 'equation', 'formula', 'latex', 'tex', 'katex', 'формула', 'уравнение'];
  return [
    { title: words.formulaBlock, subtext: words.formulaBlockHint, aliases, group, icon: <span className="tex-icon">∑</span>, onItemClick: () => { insertOrUpdateBlockForSlashMenu(editor, { type: EQUATION }); } },
    { title: words.formulaInline, subtext: words.formulaInlineHint, aliases, group, icon: <span className="tex-icon">√x</span>, onItemClick: () => insertFormula(editor) },
  ];
}

export function FormulaButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  const Components = useComponentsContext();
  if (!Components) return null;
  return <Components.FormattingToolbar.Button className="tex-button" mainTooltip={t.editor.formulaInlineHint} label={t.editor.formula} onClick={onClick}>√x</Components.FormattingToolbar.Button>;
}
