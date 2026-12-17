const CSI = '\u001b[';
const HIDE = `${CSI}?25l`;
const SHOW = `${CSI}?25h`;
const PASTE_ON = `${CSI}?2004h`;
const PASTE_OFF = `${CSI}?2004l`;
const SYNC_ON = `${CSI}?2026h`;
const SYNC_OFF = `${CSI}?2026l`;
const CLEAR_DOWN = `${CSI}J`;
const RESET = `${CSI}0m`;
const MOUSE_ON = `${CSI}?1000h${CSI}?1006h`;
const MOUSE_OFF = `${CSI}?1000l${CSI}?1006l`;
const ALT_ON = `${CSI}?1049h`;
const ALT_OFF = `${CSI}?1049l`;
const ASK_CURSOR = `${CSI}6n`;
const DEFAULT_COLUMNS = 80;
const DEFAULT_ROWS = 24;
const RESIZE_SETTLE_MS = 50;

export interface Footer { rows: string[]; row: number; column: number }
const EMPTY: Footer = { rows: [], row: 0, column: 0 };

export function footerRowAt(footer: Footer, cursorRow: number, clickRow: number): number | null {
  const at = clickRow - (cursorRow - footer.row);
  return at >= 0 && at < footer.rows.length ? at : null;
}

export interface View { rows: string[]; from: number; to: number; scroll: number }
export function viewport(lines: string[], scroll: number, rows: number): View {
  const kept = Math.max(0, Math.min(scroll, lines.length - rows));
  const end = lines.length - kept;
  const start = Math.max(0, end - rows);
  return { rows: lines.slice(start, end), from: start + 1, to: end, scroll: kept };
}

export class Screen {
  private footer: Footer = EMPTY;
  private resizing: ReturnType<typeof setTimeout> | undefined;
  private onResize = () => {
    clearTimeout(this.resizing);
    this.resizing = setTimeout(() => this.redraw(), RESIZE_SETTLE_MS);
  };
  private restored = true;
  private paged = false;
  private held: string[] = [];

  constructor(private readonly out: NodeJS.WriteStream, private readonly draw: () => Footer) {}

  get width(): number { return this.out.columns || DEFAULT_COLUMNS; }
  get height(): number { return this.out.rows || DEFAULT_ROWS; }

  start() {
    this.restored = false;
    this.out.write(`${PASTE_ON}${MOUSE_ON}`);
    this.out.on('resize', this.onResize);
  }

  restore() {
    if (this.restored) return;
    this.restored = true;
    clearTimeout(this.resizing);
    this.out.off('resize', this.onResize);
    if (this.paged) { this.out.write(ALT_OFF); this.paged = false; }
    this.out.write(`${this.erase()}${RESET}${PASTE_OFF}${MOUSE_OFF}${SHOW}`);
    this.footer = EMPTY;
  }

  get current(): Footer { return this.footer; }
  askCursor() { if (!this.restored) this.out.write(ASK_CURSOR); }

  page(rows: string[]) {
    if (this.restored) return;
    const first = !this.paged;
    this.paged = true;
    this.out.write(`${SYNC_ON}${first ? ALT_ON : ''}${HIDE}${CSI}H${CSI}2J${rows.join('\n')}${SYNC_OFF}`);
  }

  unpage() {
    if (!this.paged) return;
    this.paged = false;
    this.out.write(ALT_OFF);
    const held = this.held;
    this.held = [];
    this.frame(held.length ? `${held.join('\n')}\n` : '');
  }

  print(lines: string[]) {
    if (!lines.length) return;
    if (this.paged) { this.held.push(...lines); return; }
    this.frame(`${lines.join('\n')}\n`);
  }

  redraw() { this.frame(''); }

  clear() {
    this.out.write(`${this.erase()}${CSI}2J${CSI}H`);
    this.footer = EMPTY;
    this.redraw();
  }

  private erase(): string {
    const width = this.width;
    const wrapped = this.footer.rows.slice(0, this.footer.row).reduce((sum, row) => sum + Math.max(1, Math.ceil(Bun.stringWidth(row) / width)), 0);
    const up = wrapped + Math.floor(this.footer.column / width);
    return `\r${up > 0 ? `${CSI}${up}A` : ''}${CLEAR_DOWN}`;
  }

  private frame(above: string) {
    if (this.restored) { this.out.write(above); return; }
    if (this.paged) return;
    const next = this.draw();
    const last = next.rows.length - 1;
    const back = last - next.row;
    const place = `${back > 0 ? `${CSI}${back}A` : ''}\r${next.column > 0 ? `${CSI}${next.column}C` : ''}`;
    this.out.write(`${SYNC_ON}${HIDE}${this.erase()}${above}${next.rows.join('\n')}${place}${SHOW}${SYNC_OFF}`);
    this.footer = next;
  }
}
