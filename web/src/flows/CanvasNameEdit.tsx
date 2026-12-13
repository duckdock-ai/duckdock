import { useState } from 'react';
import { TextInput } from '@astryxdesign/core/TextInput';

export function CanvasNameEdit({ label, name, most, className, onDone }: { label: string; name: string; most: number; className: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name);
  const done = (keep: boolean) => onDone(keep && value.trim() ? value.trim() : null);
  return (
    <span className={`${className} nodrag nopan`} onBlur={() => done(true)}>
      <TextInput label={label} isLabelHidden size="sm" hasAutoFocus value={value} onChange={(next) => setValue(next.slice(0, most))} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }} />
    </span>
  );
}
