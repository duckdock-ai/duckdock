export const UNREADABLE = ['no_text', 'encrypted', 'failed', 'empty', 'too_large'] as const;
export type Unreadable = (typeof UNREADABLE)[number];
export const PLACES = ['document', 'page', 'slide', 'sheet', 'file'] as const;
export type Place = (typeof PLACES)[number];
export interface Where { at: Place; n: number; name: string }
export const LEFT_OUT = ['small', 'format', 'limit', 'large', 'hidden', 'outside', 'off', 'budget', 'failed', 'waiting'] as const;
export type LeftOut = (typeof LEFT_OUT)[number];
export interface Skipped { where: Where; why: LeftOut }
export const PICTURE_READS = ['picture', 'scan'] as const;
export type PictureRead = (typeof PICTURE_READS)[number];
export interface DocumentPicture { where: Where; read: PictureRead; type: string; bytes: Uint8Array }
export interface DocumentPage { page: number; text: string }
export type ParsedDocument =
  | { kind: 'markdown'; text: string; pictures?: DocumentPicture[]; skipped?: Skipped[] }
  | { kind: 'pages'; pages: DocumentPage[]; pictures?: DocumentPicture[]; skipped?: Skipped[] }
  | { kind: 'unreadable'; reason: Unreadable; detail: string };
export type ReadDocument = Exclude<ParsedDocument, { kind: 'unreadable' }>;
export interface DocumentParser {
  id: string;
  name: string;
  extensions: string[];
  mimeTypes: string[];
  parse(bytes: Uint8Array, name: string): Promise<ParsedDocument>;
}

export const unreadable = (reason: Unreadable, detail = ''): ParsedDocument => ({ kind: 'unreadable', reason, detail });
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const PICTURE_MARK = /\uE000(\d+)\uE001/g;
export const pictureMark = (index: number) => `\uE000${index}\uE001`;
