import { useState, type MouseEvent, type ReactNode } from 'react';
import { Lightbox } from '@astryxdesign/core/Lightbox';
import { Text } from '@astryxdesign/core/Text';
import { FILES_ROUTE, pictureNamesIn } from '../../../server/src/platform/files.shared';
import { useT } from '../platform/i18n';

function useLarge(markdown: string) {
  const t = useT();
  const [open, setOpen] = useState<number | null>(null);
  const names = pictureNamesIn(markdown);
  const viewer = open === null ? null : <Lightbox isOpen onOpenChange={(isOpen) => { if (!isOpen) setOpen(null); }} media={names.map((name, n) => ({ src: `${FILES_ROUTE}${name}`, alt: t.task.pictureLarge(n + 1) }))} index={open} onIndexChange={setOpen} hasZoom />;
  return { names, show: setOpen, viewer };
}

export function PicturesLarge({ markdown, children }: { markdown: string; children: ReactNode }) {
  const { names, show, viewer } = useLarge(markdown);
  const clicked = (e: MouseEvent<HTMLElement>) => {
    const target = e.target;
    if (!(target instanceof HTMLImageElement)) return;
    const at = names.indexOf(pictureNamesIn(target.getAttribute('src') ?? '')[0] ?? '');
    if (at < 0) return;
    e.preventDefault();
    show(at);
  };
  return <div className="task-pictures" onClick={clicked}>{children}{viewer}</div>;
}

export function PicturesLine({ markdown }: { markdown: string }) {
  const t = useT();
  const { names, show, viewer } = useLarge(markdown);
  if (!names.length) return null;
  return (
    <>
      <button type="button" className="task-pictures-line" onClick={() => show(0)}><Text type="supporting" color="secondary">{t.task.picturesAttached(names.length)}</Text></button>
      {viewer}
    </>
  );
}
