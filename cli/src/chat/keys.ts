export type KeyName =
  | 'enter' | 'newline' | 'tab' | 'backtab' | 'escape' | 'backspace' | 'delete' | 'up' | 'down' | 'left' | 'right'
  | 'home' | 'end' | 'wordLeft' | 'wordRight' | 'deleteWord' | 'killStart' | 'killEnd' | 'interrupt' | 'eof' | 'redraw' | 'expand' | 'doIt';
export type Key = { kind: 'key'; name: KeyName } | { kind: 'text'; text: string } | { kind: 'paste'; text: string }
  | { kind: 'mouse'; button: number; x: number; y: number; down: boolean } | { kind: 'cursor'; row: number; column: number };

const PASTE_START = '\u001b[200~';
const PASTE_END = '\u001b[201~';
const ESC = '\u001b';
const SEQUENCES: Record<string, KeyName> = {
  '\u001b[A': 'up', '\u001b[B': 'down', '\u001b[C': 'right', '\u001b[D': 'left',
  '\u001bOA': 'up', '\u001bOB': 'down', '\u001bOC': 'right', '\u001bOD': 'left',
  '\u001b[H': 'home', '\u001b[F': 'end', '\u001bOH': 'home', '\u001bOF': 'end', '\u001b[1~': 'home', '\u001b[4~': 'end', '\u001b[7~': 'home', '\u001b[8~': 'end',
  '\u001b[3~': 'delete', '\u001b[Z': 'backtab',
  '\u001b[1;5D': 'wordLeft', '\u001b[1;5C': 'wordRight', '\u001b[1;3D': 'wordLeft', '\u001b[1;3C': 'wordRight', '\u001bb': 'wordLeft', '\u001bf': 'wordRight',
  '\u001b\r': 'newline', '\u001b\n': 'newline', '\u001b[13;2u': 'newline', '\u001b[13;5u': 'newline', '\u001b\u007f': 'deleteWord', '\u001b\b': 'deleteWord',
};
const CONTROLS: Record<string, KeyName> = {
  '\r': 'enter', '\n': 'newline', '\t': 'tab', '\u007f': 'backspace', '\b': 'backspace', '\u0003': 'interrupt', '\u0004': 'eof',
  '\u0001': 'home', '\u0005': 'end', '\u0015': 'killStart', '\u000b': 'killEnd', '\u0017': 'deleteWord', '\u000c': 'redraw', '\u000f': 'expand', '\u0019': 'doIt',
  '\u0002': 'left', '\u0006': 'right', '\u0010': 'up', '\u000e': 'down',
};
const CSI_END = /[@-~]/;
const CSI = `${ESC}[`;
const MOUSE = /^<(\d+);(\d+);(\d+)([Mm])$/;
const CURSOR = /^(\d+);(\d+)R$/;

function reported(sequence: string): Key | null {
  if (!sequence.startsWith(CSI)) return null;
  const body = sequence.slice(CSI.length);
  const mouse = MOUSE.exec(body);
  if (mouse) return { kind: 'mouse', button: Number(mouse[1]), x: Number(mouse[2]), y: Number(mouse[3]), down: mouse[4] === 'M' };
  const cursor = CURSOR.exec(body);
  return cursor ? { kind: 'cursor', row: Number(cursor[1]), column: Number(cursor[2]) } : null;
}

function sequenceAt(input: string, at: number): string {
  if (input[at + 1] !== '[' && input[at + 1] !== 'O') return input.slice(at, at + 2);
  let end = at + 2;
  while (end < input.length && !CSI_END.test(input[end] ?? '')) end += 1;
  return input.slice(at, end + 1);
}

export interface Parsing { keys: Key[]; pasting: string | null }
export function parseKeys(input: string, pasting: string | null = null): Parsing {
  const keys: Key[] = [];
  let text = '';
  const flush = () => { if (text) keys.push({ kind: 'text', text }); text = ''; };
  let paste = pasting;
  let at = 0;
  while (at < input.length) {
    if (paste !== null) {
      const end = input.indexOf(PASTE_END, at);
      if (end < 0) { paste += input.slice(at); break; }
      keys.push({ kind: 'paste', text: paste + input.slice(at, end) });
      paste = null;
      at = end + PASTE_END.length;
      continue;
    }
    if (input.startsWith(PASTE_START, at)) { flush(); paste = ''; at += PASTE_START.length; continue; }
    const char = input[at] ?? '';
    if (char === ESC) {
      flush();
      if (at === input.length - 1) { keys.push({ kind: 'key', name: 'escape' }); break; }
      const sequence = sequenceAt(input, at);
      const name = SEQUENCES[sequence];
      const report = name ? null : reported(sequence);
      if (name) keys.push({ kind: 'key', name });
      else if (report) keys.push(report);
      at += sequence.length;
      continue;
    }
    const control = CONTROLS[char];
    if (control) { flush(); keys.push({ kind: 'key', name: control }); at += 1; continue; }
    if (char >= ' ') text += char;
    at += 1;
  }
  flush();
  return { keys, pasting: paste };
}
