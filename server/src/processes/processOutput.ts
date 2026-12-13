import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';

export class ProcessOutput {
  private dropped = 0;
  private read = 0;
  constructor(private readonly file: string, private readonly cap: number) {}

  private size(): number { return existsSync(this.file) ? statSync(this.file).size : 0; }
  private kept(): Buffer { return existsSync(this.file) ? readFileSync(this.file) : Buffer.alloc(0); }
  private printed(): number { return this.dropped + this.size(); }

  trim(): void {
    if (this.size() < this.cap + this.cap) return;
    const all = this.kept();
    writeFileSync(this.file, all.subarray(all.length - this.cap));
    this.dropped += all.length - this.cap;
  }
  lastPrinted(): number | null { return this.size() ? statSync(this.file).mtimeMs : null; }
  get truncated(): boolean { return this.dropped > 0; }
  hasUnread(): boolean { return this.printed() > this.read; }
  tail(bytes: number): string {
    const all = this.kept();
    return all.subarray(Math.max(0, all.length - bytes)).toString('utf8');
  }
  unread(bytes: number): { output: string; missed: boolean } {
    const all = this.kept();
    const printed = this.dropped + all.length;
    const from = Math.max(this.read, this.dropped, printed - bytes);
    const missed = from > this.read;
    this.read = printed;
    return { output: all.subarray(from - this.dropped).toString('utf8'), missed };
  }
  lines(limit: number, offset?: number): { text: string; total: number; from: number } {
    const all = this.kept().toString('utf8').replace(/\r\n/g, '\n').split('\n');
    if (all.at(-1) === '') all.pop();
    const from = offset === undefined ? Math.max(0, all.length - limit) : Math.min(offset, all.length);
    return { text: all.slice(from, from + limit).join('\n'), total: all.length, from };
  }
}
