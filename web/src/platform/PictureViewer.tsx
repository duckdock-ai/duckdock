import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';
import { NavIcon } from './icons';
import { onOpenPictures, type OpenedPictures } from './pictureScope';
import { FileView, nameOf } from './viewers';

const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

function useKeys(shown: OpenedPictures | null, go: (at: number) => void) {
  useEffect(() => {
    if (!shown) return undefined;
    const last = shown.files.length - 1;
    const heard = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      const step = STEPS[e.key];
      const at = step !== undefined ? shown.at + step : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
      if (at === null) return;
      e.preventDefault();
      go(Math.min(last, Math.max(0, at)));
    };
    window.addEventListener('keydown', heard);
    return () => window.removeEventListener('keydown', heard);
  }, [shown, go]);
}

export function PictureViewer() {
  const t = useT();
  const [shown, setShown] = useState<OpenedPictures | null>(null);
  useEffect(() => onOpenPictures(setShown), []);
  const go = (at: number) => setShown((now) => (now ? { ...now, at } : now));
  useKeys(shown, go);
  const file = shown?.files[shown.at];
  if (!shown || !file) return null;
  const close = () => setShown(null);
  const many = shown.files.length > 1;
  return (
    <Dialog isOpen onOpenChange={(open) => { if (!open) close(); }} variant="fullscreen" padding={0} className="picture-viewer">
      <div className="pv" aria-label={t.pictures.viewer}>
        <div className="pv-top">
          <Button variant="ghost" isIconOnly icon={<NavIcon name="close" />} label={t.pictures.close} onClick={close} />
        </div>
        <div className="pv-stage" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <FileView key={file.src} file={file} fit="full" />
        </div>
        <div className="pv-bar">
          <span className="pv-name" title={file.path}><Text color="inherit" maxLines={1}>{nameOf(file)}</Text></span>
          {many && (
            <span className="pv-pager">
              <Button variant="ghost" isIconOnly icon={<NavIcon name="prev" />} label={t.pictures.previous} isDisabled={shown.at === 0} onClick={() => go(shown.at - 1)} />
              <span className="pv-count" aria-live="polite"><Text color="inherit" hasTabularNumbers>{t.pictures.count(shown.at + 1, shown.files.length)}</Text></span>
              <Button variant="ghost" isIconOnly icon={<NavIcon name="next" />} label={t.pictures.next} isDisabled={shown.at === shown.files.length - 1} onClick={() => go(shown.at + 1)} />
            </span>
          )}
          <span className="pv-end" />
        </div>
      </div>
    </Dialog>
  );
}
