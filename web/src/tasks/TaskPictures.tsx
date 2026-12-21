import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { FILES_ROUTE, pictureNamesIn } from '../../../server/src/platform/files.shared';
import { useT } from '../platform/i18n';

type Fit = 'width' | 'full';
const CAP_PROPERTY = '--picture-cap';
const OWN_PICTURE = `img[src*="${FILES_ROUTE}"]`;
const VIEWER = '.picture-view';

function PictureView({ names, at, onAt, onClose }: { names: string[]; at: number; onAt: (at: number) => void; onClose: () => void }) {
  const t = useT();
  const [fit, setFit] = useState<Fit>('width');
  const [size, setSize] = useState('');
  const name = names[at] ?? '';
  const many = names.length > 1;
  const turn = (step: number) => { setSize(''); onAt((at + step + names.length) % names.length); };
  const tools = (
    <span className="picture-view-tools">
      {many && <Button size="sm" variant="ghost" label={t.task.picturePrevious} onClick={() => turn(-1)} />}
      {many && <Button size="sm" variant="ghost" label={t.task.pictureNext} onClick={() => turn(1)} />}
      <SegmentedControl label={t.task.pictureScale} size="sm" value={fit} onChange={(next) => setFit(next === 'full' ? 'full' : 'width')}>
        <SegmentedControlItem value="width" label={t.task.pictureFitWidth} />
        <SegmentedControlItem value="full" label={t.task.pictureFullSize} />
      </SegmentedControl>
    </span>
  );
  return (
    <Dialog isOpen onOpenChange={(isOpen) => { if (!isOpen) onClose(); }} variant="fullscreen" padding={0}>
      <section className="picture-view">
        <div className="picture-view-head"><DialogHeader title={many ? t.task.pictureOf(at + 1, names.length) : t.task.pictureLarge(at + 1)} subtitle={size} endContent={tools} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }} /></div>
        <div className="picture-view-body" data-fit={fit}>
          <img key={name} src={`${FILES_ROUTE}${name}`} alt={t.task.pictureLarge(at + 1)} onLoad={(e) => setSize(t.task.pictureSize(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))} />
        </div>
      </section>
    </Dialog>
  );
}

function useLarge(markdown: string) {
  const [open, setOpen] = useState<number | null>(null);
  const names = pictureNamesIn(markdown);
  const viewer = open === null ? null : <PictureView names={names} at={open} onAt={setOpen} onClose={() => setOpen(null)} />;
  return { names, show: setOpen, viewer };
}

function marked(picture: HTMLImageElement, cap: number, sized: (width: number, height: number) => string) {
  if (!picture.naturalWidth) return;
  const shown = Math.min(picture.naturalWidth, picture.parentElement?.clientWidth || picture.naturalWidth);
  const tall = (picture.naturalHeight * shown) / picture.naturalWidth > cap;
  picture.toggleAttribute('data-tall', tall);
  picture.style.width = tall ? `${shown}px` : '';
  const frame = picture.parentElement;
  if (frame) { if (tall) frame.dataset.pictureSize = sized(picture.naturalWidth, picture.naturalHeight); else delete frame.dataset.pictureSize; }
}

export function PicturesLarge({ markdown, children }: { markdown: string; children: ReactNode }) {
  const t = useT();
  const { names, show, viewer } = useLarge(markdown);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = box.current;
    if (!at) return undefined;
    const cap = parseFloat(getComputedStyle(at).getPropertyValue(CAP_PROPERTY));
    const mark = (picture: Element) => { if (picture instanceof HTMLImageElement && picture.matches(OWN_PICTURE) && !picture.closest(VIEWER)) marked(picture, cap, t.task.pictureSize); };
    const loaded = (e: Event) => { if (e.target instanceof Element) mark(e.target); };
    at.querySelectorAll(OWN_PICTURE).forEach(mark);
    at.addEventListener('load', loaded, true);
    return () => at.removeEventListener('load', loaded, true);
  }, [markdown, t]);
  const clicked = (e: MouseEvent<HTMLElement>) => {
    const target = e.target;
    if (!(target instanceof HTMLImageElement) || target.closest(VIEWER)) return;
    const found = names.indexOf(pictureNamesIn(target.getAttribute('src') ?? '')[0] ?? '');
    if (found < 0) return;
    e.preventDefault();
    show(found);
  };
  return <div ref={box} className="task-pictures" onClick={clicked}>{children}{viewer}</div>;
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
