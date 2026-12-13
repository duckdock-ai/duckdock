import { useEffect, useState } from 'react';

const GLYPHS = [...'/\\|-_=+<>~:*'];
const TAIL = 4;
const STEP_MS = 45;
const SETTLE_PER_STEP = 0.5;
const WORD = /[\p{L}\p{N}]/u;
const quiet = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)] ?? '';

function tails(chars: string[]): number[] {
  const marked: number[] = [];
  let i = 0;
  while (i < chars.length) {
    if (!WORD.test(chars[i] ?? '')) { i += 1; continue; }
    let end = i;
    while (end < chars.length && WORD.test(chars[end] ?? '')) end += 1;
    for (let k = Math.max(i, end - TAIL); k < end; k += 1) marked.push(k);
    i = end;
  }
  return marked;
}

const scrambled = (text: string) => { const chars = [...text]; const open = new Set(tails(chars)); return chars.map((c, at) => (open.has(at) ? glyph() : c)).join(''); };

function useDecoded(text: string): string {
  const reduced = quiet();
  const [shown, setShown] = useState(() => (reduced ? text : scrambled(text)));
  useEffect(() => {
    if (reduced) return undefined;
    const chars = [...text];
    const marked = tails(chars);
    let settled = 0;
    let last = 0;
    let frame = requestAnimationFrame(function tick(now) {
      if (now - last >= STEP_MS) {
        last = now;
        settled += SETTLE_PER_STEP;
        const open = new Set(marked.slice(Math.floor(settled)));
        setShown(chars.map((c, at) => (open.has(at) ? glyph() : c)).join(''));
      }
      if (Math.floor(settled) < marked.length) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [text, reduced]);
  return reduced ? text : shown;
}

export function Decoded({ text }: { text: string }) {
  const shown = useDecoded(text.toLocaleUpperCase());
  return (
    <span className="decoded" aria-label={text}>
      <span aria-hidden="true">{shown}</span>
      <span className="decoded-cursor" aria-hidden="true" />
    </span>
  );
}
