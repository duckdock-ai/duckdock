import { MiniMap, Panel, useReactFlow, useViewport } from '@xyflow/react';
import { IconButton } from '@astryxdesign/core/IconButton';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PERCENT } from '../platform/units';

const ZOOM_MS = 160;
const MINI_RADIUS = 4;
const FIT = { padding: 0.2, maxZoom: 1, duration: ZOOM_MS };

export interface CanvasHistory { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void }

export function CanvasControls({ history, onTidy }: { history?: CanvasHistory; onTidy?: () => void }) {
  const t = useT();
  const { zoomIn, zoomOut, fitView, zoomTo } = useReactFlow();
  const { zoom } = useViewport();
  return (
    <>
      <Panel position="bottom-left" className="canvas-controls" aria-label={t.canvas.controls}>
        <IconButton size="sm" variant="ghost" label={t.canvas.zoomOut} tooltip={t.canvas.zoomOut} icon={<NavIcon name="minus" />} onClick={() => { void zoomOut({ duration: ZOOM_MS }); }} />
        <button type="button" className="canvas-zoom" title={t.canvas.zoomReset} onClick={() => { void zoomTo(1, { duration: ZOOM_MS }); }}>{Math.round(zoom * PERCENT)}%</button>
        <IconButton size="sm" variant="ghost" label={t.canvas.zoomIn} tooltip={t.canvas.zoomIn} icon={<NavIcon name="plus" />} onClick={() => { void zoomIn({ duration: ZOOM_MS }); }} />
        <IconButton size="sm" variant="ghost" label={t.canvas.fit} tooltip={t.canvas.fit} icon={<NavIcon name="fit" />} onClick={() => { void fitView(FIT); }} />
        {history && (
          <>
            <span className="canvas-controls-gap" aria-hidden="true" />
            <IconButton size="sm" variant="ghost" label={t.pipelines.undo} tooltip={t.canvas.undoKeys} icon={<NavIcon name="undo" />} isDisabled={!history.canUndo} onClick={history.undo} />
            <IconButton size="sm" variant="ghost" label={t.pipelines.redo} tooltip={t.canvas.redoKeys} icon={<NavIcon name="redo" />} isDisabled={!history.canRedo} onClick={history.redo} />
          </>
        )}
        {onTidy && <IconButton size="sm" variant="ghost" label={t.pipelines.autoLayout} tooltip={t.canvas.tidyHint} icon={<NavIcon name="tidy" />} onClick={onTidy} />}
      </Panel>
      <MiniMap className="canvas-minimap" position="bottom-right" pannable zoomable ariaLabel={t.canvas.minimap} nodeBorderRadius={MINI_RADIUS} />
    </>
  );
}
