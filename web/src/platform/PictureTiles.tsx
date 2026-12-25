import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';
import { useOpenPicture } from './pictureScope';
import { FileView, nameOf, type ViewedFile } from './viewers';

const THUMBS_SHOWN = 3;
const SHOTS_SHOWN = 4;

export function PictureThumbs({ files }: { files: ViewedFile[] }) {
  const t = useT();
  const open = useOpenPicture();
  if (!files.length) return null;
  const shown = files.slice(0, THUMBS_SHOWN);
  const left = files.length - shown.length;
  return (
    <span className="picture-thumbs">
      {shown.map((file) => (
        <button key={file.src} type="button" className="picture-thumb" title={nameOf(file)} aria-label={t.pictures.open(nameOf(file))} onClick={(e) => { e.stopPropagation(); open(file, files); }}>
          <FileView file={file} fit="thumb" />
        </button>
      ))}
      {left > 0 && <span className="picture-thumb-more"><Text type="supporting" color="secondary" hasTabularNumbers>{t.pictures.more(left)}</Text></span>}
    </span>
  );
}

export function PictureShots({ files }: { files: ViewedFile[] }) {
  const t = useT();
  const open = useOpenPicture();
  if (!files.length) return null;
  const shown = files.slice(0, SHOTS_SHOWN);
  return (
    <span className={`picture-shots${shown.length > 1 ? ' many' : ''}`}>
      {shown.map((file) => (
        <button key={file.src} type="button" className="picture-shot" title={file.path} aria-label={t.pictures.open(nameOf(file))} onClick={() => open(file, files)}>
          <FileView file={file} fit="large" />
        </button>
      ))}
    </span>
  );
}

export function PicturePreviews({ files }: { files: ViewedFile[] }) {
  const t = useT();
  const open = useOpenPicture();
  if (!files.length) return null;
  return (
    <span className="picture-previews">
      {files.map((file) => (
        <button key={file.src} type="button" className="picture-preview" title={file.path} aria-label={t.pictures.open(nameOf(file))} onClick={() => open(file, files)}>
          <span className="picture-preview-frame"><FileView file={file} fit="tile" /></span>
          <span className="picture-preview-name"><Text type="supporting" color="secondary" maxLines={1}>{nameOf(file)}</Text></span>
        </button>
      ))}
    </span>
  );
}
