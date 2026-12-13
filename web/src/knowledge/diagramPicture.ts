import { depthOf, type DiagramItem } from '../../../server/src/knowledge/diagram.shared';
import { boxOf } from './diagramDrawn';
import type { Frame } from './diagramLayout';
import { outlineOf, textShareOf } from './diagramShapes';
import type { Drawn } from './useDiagram';

const PAD = 28;
const FONT = 13;
const LINE = 17;
const SMALL = 11;
const CHARS = 24;
const GLYPH = 7;
const TEXT_INSET = 14;
const RADIUS = 8;
const DOT = 9;
const BADGE = 10;
const HUNDRED = 100;
const HALF = 2;
const SCALE = 2;
const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\))$/;
function groundOf(from: Element): string {
  for (let at: Element | null = from; at; at = at.parentElement) { const paint = getComputedStyle(at).backgroundColor; if (!CLEAR.test(paint)) return paint; }
  return 'transparent';
}
const safe = (text: string) => text.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

function wrapped(text: string, perLine: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= perLine) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  return lines;
}

const textAt = (lines: string[], x: number, middle: number, more: string) => lines.map((line, n) => `<text x="${x}" y="${middle + (n - (lines.length - 1) / HALF) * LINE}" dominant-baseline="middle" ${more}>${safe(line)}</text>`).join('');

function itemPart(surface: HTMLElement, item: DiagramItem, box: Frame, marks: number[]): string {
  const node = surface.querySelector(`[data-id="${CSS.escape(item.id)}"] > div`);
  if (!node) return '';
  const look = getComputedStyle(node);
  const badge = node.querySelector('.dg-badge');
  const pin = badge ? getComputedStyle(badge) : look;
  const badges = marks.map((n, at) => { const cx = box.x + box.w - at * (BADGE * HALF + 2); return `<circle cx="${cx}" cy="${box.y}" r="${BADGE}" fill="${pin.backgroundColor}"/><text x="${cx}" y="${box.y}" text-anchor="middle" dominant-baseline="central" font-size="${SMALL}" font-weight="700" fill="${pin.color}">${n}</text>`; }).join('');
  if (item.kind === 'entry') return `<circle cx="${box.x + box.w / HALF}" cy="${box.y + box.h / HALF}" r="${DOT}" fill="${look.backgroundColor}"/>`;
  if (item.kind === 'group') return `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${RADIUS}" fill="${look.backgroundColor}" stroke="${look.borderTopColor}" stroke-dasharray="5 4"/><text x="${box.x + TEXT_INSET}" y="${box.y + LINE + 2}" font-size="12" font-weight="600" fill="${look.color}">${safe(item.title)}</text>${badges}`;
  const outline = outlineOf(item.shape);
  const drawn = node.querySelector('.dg-shape path');
  const paint = drawn ? getComputedStyle(drawn) : null;
  const body = outline && paint
    ? `<path d="${outline}" transform="translate(${box.x} ${box.y}) scale(${box.w / HUNDRED} ${box.h / HUNDRED})" vector-effect="non-scaling-stroke" fill="${paint.fill}" stroke="${paint.stroke}"/>`
    : `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="${item.shape === 'round' ? box.h / HALF : RADIUS}" fill="${look.backgroundColor}" stroke="${look.borderTopColor}"/>`;
  const centred = !!outline;
  const words = textAt(wrapped(item.title, Math.max(1, Math.round(((box.w - TEXT_INSET * HALF) * textShareOf(item.shape)) / GLYPH))), centred ? box.x + box.w / HALF : box.x + TEXT_INSET, box.y + box.h / HALF, `font-size="${FONT}" font-weight="${item.kind === 'note' ? '400' : '600'}" fill="${look.color}"${centred ? ' text-anchor="middle"' : ''}`);
  return `${body}${words}${badges}`;
}

function linkParts(surface: HTMLElement, ground: string): string {
  const tips = new Map<string, string>();
  const tipOf = (colour: string) => { if (!tips.has(colour)) tips.set(colour, `tip${tips.size}`); return tips.get(colour) ?? ''; };
  const lines = [...surface.querySelectorAll<SVGPathElement>('.react-flow__edge-path')].map((path) => { const look = getComputedStyle(path); return `<path d="${path.getAttribute('d') ?? ''}" fill="none" stroke="${look.stroke}" stroke-width="${look.strokeWidth}" marker-end="url(#${tipOf(look.stroke)})"/>`; });
  const labels = [...surface.querySelectorAll<HTMLElement>('button.dg-label')].map((label) => {
    const at = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(label.style.transform);
    return at ? textAt(wrapped(label.textContent, CHARS), Number(at[1]), Number(at[2]), `font-size="${SMALL}" text-anchor="middle" fill="${getComputedStyle(label).color}" paint-order="stroke" stroke="${ground}" stroke-width="5"`) : '';
  });
  const defs = [...tips].map(([colour, id]) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="${colour}"/></marker>`);
  return `<defs>${defs.join('')}</defs>${lines.join('')}${labels.join('')}`;
}

export function pictureOf(surface: HTMLElement, drawn: Drawn): { svg: string; w: number; h: number } {
  const { diagram } = drawn;
  const placed = [...diagram.items].sort((a, b) => depthOf(diagram, a.id) - depthOf(diagram, b.id)).flatMap((item) => { const box = boxOf(drawn, item.id); return box ? [{ item, box }] : []; });
  const left = Math.min(0, ...placed.map((p) => p.box.x)) - PAD;
  const top = Math.min(0, ...placed.map((p) => p.box.y)) - PAD;
  const legend = [...diagram.marks].sort((a, b) => a.n - b.n).map((k) => `${k.n}. ${k.text}`);
  const w = Math.max(...placed.map((p) => p.box.x + p.box.w), 0) + PAD - left;
  const bottom = Math.max(...placed.map((p) => p.box.y + p.box.h), 0) + PAD;
  const h = bottom - top + legend.length * LINE + (legend.length ? PAD / HALF : 0);
  const ground = groundOf(surface.querySelector('.react-flow') ?? surface);
  const ink = getComputedStyle(surface).color;
  const groups = placed.filter((p) => p.item.kind === 'group');
  const rest = placed.filter((p) => p.item.kind !== 'group');
  const marksOf = (id: string) => diagram.marks.filter((k) => k.items.includes(id)).map((k) => k.n);
  const part = (p: { item: DiagramItem; box: Frame }) => itemPart(surface, p.item, p.box, marksOf(p.item.id));
  const notes = legend.map((line, n) => `<text x="${left + PAD}" y="${bottom + n * LINE}" font-size="12" fill="${ink}">${safe(line)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${w} ${h}" width="${w}" height="${h}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif"><rect x="${left}" y="${top}" width="${w}" height="${h}" fill="${ground}"/>${groups.map(part).join('')}${linkParts(surface, ground)}${rest.map(part).join('')}${notes}</svg>`;
  return { svg, w, h };
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function savePicture(surface: HTMLElement, drawn: Drawn, name: string, as: 'svg' | 'png'): Promise<void> {
  const { svg, w, h } = pictureOf(surface, drawn);
  const vector = new Blob([svg], { type: 'image/svg+xml' });
  if (as === 'svg') { download(vector, `${name}.svg`); return; }
  const image = new Image();
  image.src = URL.createObjectURL(vector);
  await image.decode();
  const sheet = document.createElement('canvas');
  sheet.width = w * SCALE;
  sheet.height = h * SCALE;
  sheet.getContext('2d')?.drawImage(image, 0, 0, sheet.width, sheet.height);
  URL.revokeObjectURL(image.src);
  const png = await new Promise<Blob | null>((done) => sheet.toBlob(done, 'image/png'));
  if (png) download(png, `${name}.png`);
}
