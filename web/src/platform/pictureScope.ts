import { createContext, useContext } from 'react';
import { sameFile, type ViewedFile } from './viewers';

const PICTURES_OPENED = 'duckdock-open-pictures';
export interface OpenedPictures { files: ViewedFile[]; at: number }

export const openPictures = (files: ViewedFile[], at: number): void => { window.dispatchEvent(new CustomEvent<OpenedPictures>(PICTURES_OPENED, { detail: { files, at } })); };
export function onOpenPictures(open: (opened: OpenedPictures) => void): () => void {
  const heard = (e: Event) => open((e as CustomEvent<OpenedPictures>).detail);
  window.addEventListener(PICTURES_OPENED, heard);
  return () => window.removeEventListener(PICTURES_OPENED, heard);
}

const NO_PICTURES: ViewedFile[] = [];
const Scope = createContext<ViewedFile[]>(NO_PICTURES);
export const PictureScope = Scope.Provider;

export const withoutRepeats = (files: ViewedFile[]): ViewedFile[] => files.filter((file, i) => files.findIndex((other) => sameFile(other, file)) === i);

export function useOpenPicture(): (file: ViewedFile, near?: ViewedFile[]) => void {
  const scope = useContext(Scope);
  return (file, near = []) => {
    const files = withoutRepeats([...scope, ...near.filter((one) => !scope.some((known) => sameFile(known, one)))]);
    const at = files.findIndex((one) => sameFile(one, file));
    if (at >= 0) openPictures(files, at); else openPictures([...files, file], files.length);
  };
}
