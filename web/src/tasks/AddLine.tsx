import { useState, type KeyboardEvent as InputKey } from 'react';

export function AddLine({ label, hint, onAdd }: { label: string; hint: string; onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const add = () => { const next = text.trim(); if (next) onAdd(next); setText(''); return !!next; };
  const keyed = (e: InputKey<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); if (!add()) setOpen(false); }
    if (e.key === 'Escape') { e.stopPropagation(); setText(''); setOpen(false); }
  };
  if (!open) return <button type="button" className="line-add" onClick={() => setOpen(true)}><span aria-hidden="true">+</span>{label}</button>;
  return (
    <div className="criterion adding">
      <span className="criterion-box" aria-hidden="true" />
      <input type="text" autoFocus value={text} aria-label={label} placeholder={hint} onChange={(e) => setText(e.target.value)} onKeyDown={keyed} onBlur={() => { add(); setOpen(false); }} />
    </div>
  );
}
