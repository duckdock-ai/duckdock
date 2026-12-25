import { MarkdownPicture } from './MarkdownPicture';
import { useEffect, useRef, useState } from 'react';
import { InlineCode, MarkdownLink } from './FileRef';
import { pluginCode } from './PluginCode';

const load = () => Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(async ([katex]) => {
  await import('katex/contrib/mhchem');
  return katex.default;
});

export type FormulaDisplay = 'inline' | 'block';

export function Formula({ value, display, onError }: { value: string; display: FormulaDisplay; onError?: (problem: string) => void }) {
  const drawn = useRef<HTMLSpanElement>(null);
  const [problem, setProblem] = useState('');
  const told = useRef(onError);
  useEffect(() => { told.current = onError; });
  useEffect(() => {
    let alive = true;
    void load().then((katex) => {
      const place = drawn.current;
      if (!alive || !place) return;
      let found = '';
      try { katex.render(value, place, { displayMode: display === 'block', throwOnError: true }); }
      catch (e) {
        if (!(e instanceof katex.ParseError)) throw e;
        place.textContent = value;
        found = e.message;
      }
      setProblem(found);
      told.current?.(found);
    });
    return () => { alive = false; };
  }, [value, display]);
  return <span ref={drawn} className={`formula ${display}${problem ? ' bad' : ''}`} title={problem || undefined}>{value}</span>;
}

export const MARKDOWN_PARTS = { math: Formula, inlineCode: InlineCode, link: MarkdownLink, image: MarkdownPicture, code: pluginCode() };
