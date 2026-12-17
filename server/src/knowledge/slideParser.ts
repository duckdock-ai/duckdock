import { pictureMark, type DocumentParser, type DocumentPicture, type ParsedDocument, type Skipped } from './documentShapes.shared.js';
import { pictureOf, typeOfPicture } from './pictureFiles.js';
import { attribute, elements, relations, relationsFile, textsOf, type Relation } from './xmlText.js';
import { readZip, zipText, type Zip } from './zip.js';

const PRESENTATION = 'ppt/presentation.xml';
const TITLES = new Set(['title', 'ctrTitle']);
const NOT_NOTES = new Set(['sldImg', 'sldNum', 'hdr', 'ftr', 'dt']);

interface Shape { kind: string; lines: string[] }
const placeholderOf = (shape: string) => attribute(elements(shape, 'p:ph')[0]?.attributes ?? '', 'type');
const linesOf = (xml: string) => elements(xml, 'a:p').map((p) => textsOf(p.inner, 'a:t').trim()).filter(Boolean);
const shapesOf = (xml: string): Shape[] => elements(xml, 'p:sp').map((sp) => ({ kind: placeholderOf(sp.inner), lines: linesOf(sp.inner) }));
const tablesOf = (xml: string): string[] => elements(xml, 'a:tr').map((tr) => elements(tr.inner, 'a:tc').map((tc) => linesOf(tc.inner).join(' ')).join(' | '));

interface Gathered { pictures: DocumentPicture[]; skipped: Skipped[] }
function slidePictures(zip: Zip, rels: Map<string, Relation>, n: number, into: Gathered): string[] {
  const marks: string[] = [];
  for (const rel of rels.values()) {
    const read = rel.type === 'image' ? zip.get(rel.target) : undefined;
    if (!read) continue;
    const found = pictureOf({ at: 'slide', n, name: rel.target.split('/').at(-1) ?? '' }, typeOfPicture(rel.target), read());
    if ('skipped' in found) { into.skipped.push(found.skipped); continue; }
    marks.push(pictureMark(into.pictures.length));
    into.pictures.push(found.picture);
  }
  return marks;
}

function slideText(zip: Zip, path: string, n: number, into: Gathered): string {
  const xml = zipText(zip, path);
  const rels = relations(zipText(zip, relationsFile(path)), relationsFile(path));
  const shapes = shapesOf(xml);
  const title = shapes.filter((s) => TITLES.has(s.kind)).flatMap((s) => s.lines).join(' ');
  const body = [...shapes.filter((s) => !TITLES.has(s.kind)).flatMap((s) => s.lines), ...tablesOf(xml)];
  const notesPath = [...rels.values()].find((rel) => rel.type === 'notesSlide')?.target;
  const notes = notesPath ? shapesOf(zipText(zip, notesPath)).filter((s) => !NOT_NOTES.has(s.kind)).flatMap((s) => s.lines) : [];
  const marks = slidePictures(zip, rels, n, into);
  return [`## Slide ${n}${title ? `: ${title}` : ''}`, body.join('\n'), ...marks, notes.length ? `### Notes\n\n${notes.join('\n')}` : ''].filter(Boolean).join('\n\n');
}

async function pptxSlides(bytes: Uint8Array): Promise<ParsedDocument> {
  const zip = readZip(bytes);
  const rels = relations(zipText(zip, relationsFile(PRESENTATION)), relationsFile(PRESENTATION));
  const order = elements(zipText(zip, PRESENTATION), 'p:sldId').map((one) => rels.get(attribute(one.attributes, 'r:id'))?.target ?? '').filter(Boolean);
  const gathered: Gathered = { pictures: [], skipped: [] };
  const slides = order.map((path, i) => slideText(zip, path, i + 1, gathered));
  return { kind: 'markdown', text: slides.join('\n\n'), ...gathered };
}
export const slideParser: DocumentParser = { id: 'pptx', name: 'PowerPoint (PPTX)', extensions: ['.pptx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'], parse: pptxSlides };
