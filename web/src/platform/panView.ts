export interface PanView { x: number; y: number; zoom: number }
export interface Spot { x: number; y: number }
export interface Size { width: number; height: number }

export const ZOOM = { min: 0.1, max: 4, step: 1.25, wheel: 0.0015 };
const HALF = 2;

const clamped = (zoom: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, zoom));

export function zoomAround(view: PanView, at: Spot, factor: number): PanView {
  const zoom = clamped(view.zoom * factor);
  const k = zoom / view.zoom;
  return { zoom, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k };
}

export const panBy = (view: PanView, by: Spot): PanView => ({ ...view, x: view.x + by.x, y: view.y + by.y });

export function fitted(content: Size, box: Size, room: number): PanView {
  const zoom = clamped(Math.min((box.width - room * HALF) / content.width, (box.height - room * HALF) / content.height, 1));
  return { zoom, x: (box.width - content.width * zoom) / HALF, y: (box.height - content.height * zoom) / HALF };
}
