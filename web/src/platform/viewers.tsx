import { useState } from 'react';
import { PICTURE_TYPES, extensionOf, nameOfPath, type ViewedFile } from '../../../server/src/tasks/pictures.shared';
import { useT } from './i18n';
import { NavIcon } from './icons';
import { PluginGuard, registerSlot, slotEntries, useSlot, type SlotProps } from './slots';

export type { ViewedFile } from '../../../server/src/tasks/pictures.shared';

export const BUILT_IN_VIEWERS = 'duckdock.pictures';
export const VIEW_FITS = ['thumb', 'tile', 'large', 'full'] as const;
export type ViewFit = (typeof VIEW_FITS)[number];

export const viewSlot = (extension: string): string => `view:${extension}`;
export const fileKey = (src: string): string => src.split('?')[0] ?? src;
export const kindOf = (file: ViewedFile): string => extensionOf(fileKey(file.src)) || extensionOf(file.path);
export const nameOf = (file: ViewedFile): string => nameOfPath(file.path);
export const sameFile = (a: ViewedFile, b: ViewedFile): boolean => fileKey(a.src) === fileKey(b.src);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const fitOf = (value: unknown): ViewFit => VIEW_FITS.find((fit) => fit === value) ?? 'large';

function PictureView(props: SlotProps) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  const fit = fitOf(props.fit);
  if (failed) return <span className={`picture-view failed ${fit}`} role="img" aria-label={t.pictures.failed}><NavIcon name="fileImage" /></span>;
  return <img className={`picture-view ${fit}`} src={text(props.src)} alt={text(props.name)} loading={fit === 'full' ? 'eager' : 'lazy'} decoding="async" draggable={false} onError={() => setFailed(true)} />;
}

export function registerBuiltInViewers(): void {
  for (const extension of Object.keys(PICTURE_TYPES)) registerSlot(BUILT_IN_VIEWERS, viewSlot(extension), PictureView);
}

export const hasViewer = (file: ViewedFile): boolean => slotEntries(viewSlot(kindOf(file))).length > 0;

export function FileView({ file, fit }: { file: ViewedFile; fit: ViewFit }) {
  const t = useT();
  const entry = useSlot(viewSlot(kindOf(file))).at(-1);
  if (!entry) return <span className={`picture-view none ${fit}`}>{t.pictures.noViewer(nameOf(file))}</span>;
  const Shown = entry.component;
  return <PluginGuard plugin={entry.plugin}><Shown src={file.src} name={nameOf(file)} path={file.path} fit={fit} /></PluginGuard>;
}
