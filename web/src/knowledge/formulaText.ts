const OPEN = '';
const CLOSE = '';
const MARK = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');
const FENCE = /^\s*(```|~~~)/;
const BLOCK_EDGE = '$$';
const ONE_LINE_BLOCK = /^(\s*)\$\$(.+)\$\$\s*$/;
const CODE_SPAN = /(`+)[^`]*?\1/g;
const INLINE = /(?<![\\$])\$(?!\s|\$)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?![\d$])/g;
const MATHML = 'http://www.w3.org/1998/Math/MathML';
export const TEX_ENCODING = 'application/x-tex';

export interface LiftedFormula { tex: string; block: boolean }
export interface Lifted { text: string; formulas: LiftedFormula[] }

function liftInline(line: string, keep: (formula: LiftedFormula) => string): string {
  const lifted = (prose: string) => prose.replace(INLINE, (_, tex: string) => keep({ tex: tex.trim(), block: false }));
  let out = '';
  let from = 0;
  for (const code of line.matchAll(CODE_SPAN)) {
    out += lifted(line.slice(from, code.index)) + code[0];
    from = code.index + code[0].length;
  }
  return out + lifted(line.slice(from));
}

export function liftFormulas(markdown: string): Lifted {
  const formulas: LiftedFormula[] = [];
  const keep = (formula: LiftedFormula) => `${OPEN}${formulas.push(formula) - 1}${CLOSE}`;
  const out: string[] = [];
  let fenced = false;
  let open: { indent: string; lines: string[] } | null = null;
  for (const line of markdown.split('\n')) {
    if (open) {
      if (line.trim() === BLOCK_EDGE) { out.push('', open.indent + keep({ tex: open.lines.join('\n').trim(), block: true }), ''); open = null; }
      else open.lines.push(line.trim());
      continue;
    }
    if (FENCE.test(line)) fenced = !fenced;
    const whole = fenced ? null : ONE_LINE_BLOCK.exec(line);
    if (fenced) out.push(line);
    else if (line.trim() === BLOCK_EDGE) open = { indent: line.slice(0, line.indexOf(BLOCK_EDGE)), lines: [] };
    else if (whole) out.push('', (whole[1] ?? '') + keep({ tex: (whole[2] ?? '').trim(), block: true }), '');
    else out.push(liftInline(line, keep));
  }
  if (open) out.push(open.indent + BLOCK_EDGE, ...open.lines);
  return { text: out.join('\n'), formulas };
}

export function texMark(doc: Document, tex: string, block: boolean): Element {
  const math = doc.createElementNS(MATHML, 'math');
  math.setAttribute('display', block ? 'block' : 'inline');
  const semantics = doc.createElementNS(MATHML, 'semantics');
  const annotation = doc.createElementNS(MATHML, 'annotation');
  annotation.setAttribute('encoding', TEX_ENCODING);
  annotation.textContent = tex;
  semantics.append(annotation);
  math.append(semantics);
  return math;
}

export function texOf(el: Element, block: boolean): { tex: string } | undefined {
  if (el.localName !== 'math' || (el.getAttribute('display') === 'block') !== block) return undefined;
  const tex = el.querySelector(`annotation[encoding="${TEX_ENCODING}"]`)?.textContent?.trim();
  return tex ? { tex } : undefined;
}

function settleText(text: Text, formulas: LiftedFormula[]): void {
  const host = text.parentElement;
  const whole = new RegExp(`^\\s*${MARK.source}\\s*$`).exec(text.data);
  const only = whole ? formulas[Number(whole[1])] : undefined;
  if (only?.block && host?.localName === 'p' && host.childNodes.length === 1) { host.replaceWith(texMark(text.ownerDocument, only.tex, true)); return; }
  const parts: (string | Element)[] = [];
  let from = 0;
  for (const mark of text.data.matchAll(MARK)) {
    const formula = formulas[Number(mark[1])];
    if (!formula) continue;
    parts.push(text.data.slice(from, mark.index), texMark(text.ownerDocument, formula.tex, false));
    from = mark.index + mark[0].length;
  }
  text.replaceWith(...parts, text.data.slice(from));
}

export function settleFormulas(html: string, formulas: LiftedFormula[]): string {
  if (!formulas.length) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node instanceof Text && node.data.includes(OPEN)) texts.push(node);
  for (const text of texts) settleText(text, formulas);
  return doc.body.innerHTML;
}
