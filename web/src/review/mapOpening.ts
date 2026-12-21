export interface Bounds { x: number; y: number; width: number; height: number }
export interface Card extends Bounds { id: string }
export interface Viewport { x: number; y: number; zoom: number }
export interface OpeningMap { all: Bounds; cards: Card[]; links: { from: string; to: string }[] }
export interface Room { width: number; height: number }
export interface Zooms { whole: number; readable: number }
export const EDGE_ROOM = 32;
const MOST_ZOOM = 1;

export function enclosing(boxes: Bounds[]): Bounds {
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}

const fitOf = (box: Bounds, room: Room) => Math.min((room.width - EDGE_ROOM * 2) / Math.max(box.width, 1), (room.height - EDGE_ROOM * 2) / Math.max(box.height, 1), MOST_ZOOM);
const along = (start: number, size: number, space: number, zoom: number) => (size * zoom <= space - EDGE_ROOM * 2 ? (space - size * zoom) / 2 : EDGE_ROOM) - start * zoom;
const placed = (box: Bounds, room: Room, zoom: number): Viewport => ({ x: along(box.x, box.width, room.width, zoom), y: along(box.y, box.height, room.height, zoom), zoom });

function readableAround(map: OpeningMap, room: Room, readable: number): Bounds | null {
  const degree = new Map<string, number>();
  for (const link of map.links) for (const end of [link.from, link.to]) degree.set(end, (degree.get(end) ?? 0) + 1);
  const ranked = [...map.cards].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));
  const focus = ranked[0];
  if (!focus) return null;
  const near = new Set(map.links.flatMap((link) => (link.from === focus.id ? [link.to] : link.to === focus.id ? [link.from] : [])));
  const shown: Bounds[] = [focus];
  for (const card of ranked) if (near.has(card.id) && fitOf(enclosing([...shown, card]), room) >= readable) shown.push(card);
  return enclosing(shown);
}

export function openingView(map: OpeningMap, room: Room, zooms: Zooms): Viewport {
  const whole = fitOf(map.all, room);
  const around = whole >= zooms.whole ? null : readableAround(map, room, zooms.readable);
  if (!around) return placed(map.all, room, Math.max(whole, zooms.whole));
  return placed(around, room, zooms.readable);
}
