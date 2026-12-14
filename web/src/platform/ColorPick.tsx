import { useState } from 'react';
import { Popover } from '@astryxdesign/core/Popover';
import { useT } from './i18n';

export function ColorPick({ colors, value, label, tone, onChange }: { colors: readonly string[]; value: string; label: string; tone: 'pip' | 'chip'; onChange: (color: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const names: Record<string, string> = t.canvas.noteColors;
  const nameOf = (color: string) => names[color] ?? color;
  const dot = (color: string) => <span className={tone === 'pip' ? `pip pip-${color}` : `chip-dot chip-${color}`} />;
  const swatches = (
    <div className="color-swatches" role="group" aria-label={label}>
      {colors.map((color) => (
        <button key={color} type="button" className={`color-swatch${color === value ? ' on' : ''}`} aria-label={nameOf(color)} title={nameOf(color)} aria-pressed={color === value} onClick={() => { onChange(color); setOpen(false); }}>
          {dot(color)}
        </button>
      ))}
    </div>
  );
  return (
    <Popover content={swatches} isOpen={open} onOpenChange={setOpen} placement="below" alignment="start" padding={1.5} label={label}>
      <button type="button" className="color-dot" aria-label={`${label}: ${nameOf(value)}`} title={label}>{dot(value)}</button>
    </Popover>
  );
}
