import { useLayoutEffect, useRef } from 'react';

interface Props { value: string; placeholder: string; label: string; onChange: (title: string) => void; focus?: boolean; onFocused?: () => void; mark?: Record<string, string> }

export function PageTitle({ value, placeholder, label, onChange, focus, onFocused, mark }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return undefined;
    const fit = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [value]);
  useLayoutEffect(() => { if (focus && field.current) { field.current.focus(); field.current.select(); onFocused?.(); } }, [focus, onFocused]);
  return (
    <textarea
      {...mark} ref={field} className="page-title page-title-long" rows={1} value={value} placeholder={placeholder} aria-label={label}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
    />
  );
}
