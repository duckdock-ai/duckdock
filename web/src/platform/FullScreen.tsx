import type { ReactNode } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { useT } from './i18n';
import { NavIcon } from './icons';

interface Props { isOpen: boolean; onClose: () => void; label: string; children: ReactNode }

export function FullScreen({ isOpen, onClose, label, children }: Props) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={(open) => { if (!open) onClose(); }} variant="fullscreen" padding={0} maxHeight="100dvh" aria-label={label}>
      {isOpen && <div className="full-screen">{children}</div>}
    </Dialog>
  );
}

export function ExpandButton({ full, onFull }: { full: boolean; onFull: (full: boolean) => void }) {
  const t = useT();
  const label = full ? t.diagram.small : t.diagram.full;
  return <button type="button" className="icon-btn tip start" aria-pressed={full} aria-label={label} onClick={() => onFull(!full)}><NavIcon name="expand" /></button>;
}
