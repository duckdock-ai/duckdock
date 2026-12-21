import { useEffect, useRef, useState, type ReactNode } from 'react';
import { File } from '@pierre/diffs/react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import type { FilePlace } from '../platform/FileRef';
import { useT } from '../platform/i18n';
import { useDark } from '../platform/theme';
import { FileCrumbs, IconAction, ShowSwitch } from './CodeChrome';
import { CODE_LOOK, CODE_THEMES, type FileText } from './codeApi';

interface Lines { from: number; to: number }
interface Props { file: FileText; place: FilePlace; changed: boolean; onAsk: (from: number, to: number) => void; onChanges: () => void; onFolder: (folder: string) => void; lead?: ReactNode }
export function FileView({ file, place, changed, onAsk, onChanges, onFolder, lead }: Props) {
  const t = useT();
  const dark = useDark();
  const shown = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Lines | null>(null);
  const marked = picked ?? (place.from ? { from: place.from, to: place.to } : null);
  useEffect(() => {
    if (!place.from) return;
    const frame = requestAnimationFrame(() => {
      const box = shown.current;
      if (!box) return;
      for (const host of box.querySelectorAll('*')) {
        const line = host.shadowRoot?.querySelector(`[data-line="${place.from}"]`);
        if (line) box.scrollTop += line.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [file, place.from]);
  return (
    <>
      <FileCrumbs path={file.path} onFolder={onFolder} lead={lead}>
        {picked && <Button size="sm" variant="secondary" label={t.code.askLines(picked.from, picked.to)} onClick={() => onAsk(picked.from, picked.to)} />}
        <IconAction icon="copy" label={t.code.copyPath} onClick={() => { void navigator.clipboard.writeText(file.path); }} />
        <IconAction icon="chat" label={t.code.askFile} onClick={() => onAsk(0, 0)} />
        {changed && <ShowSwitch value="file" onChange={(next) => { if (next === 'changes') onChanges(); }} />}
      </FileCrumbs>
      {file.cut && <div className="code-note"><Text type="supporting" color="secondary">{t.code.cut}</Text></div>}
      {file.binary ? <div className="code-note"><Text color="secondary">{t.code.binary(file.size)}</Text></div> : (
        <div className="code-shown" ref={shown}>
          <File
            file={{ name: file.path, contents: file.text }}
            selectedLines={marked ? { start: marked.from, end: marked.to } : null}
            options={{
              theme: CODE_THEMES, unsafeCSS: CODE_LOOK, themeType: dark ? 'dark' : 'light', overflow: 'scroll', disableFileHeader: true, enableLineSelection: true,
              onLineSelected: (range) => setPicked(range ? { from: Math.min(range.start, range.end), to: Math.max(range.start, range.end) } : null),
            }}
          />
        </div>
      )}
    </>
  );
}
