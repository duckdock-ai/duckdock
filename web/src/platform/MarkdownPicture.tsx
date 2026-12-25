import { useFileScope } from './FileRef';
import { PictureShots } from './PictureTiles';
import { pictureOfSrc } from '../../../server/src/tasks/pictures.shared';

export function MarkdownPicture({ src, alt }: { src: string; alt: string }) {
  const scope = useFileScope();
  const file = pictureOfSrc(src, alt, scope?.copy ?? '');
  if (!file) return <img className="markdown-picture" src={src} alt={alt} loading="lazy" />;
  return <PictureShots files={[file]} />;
}
