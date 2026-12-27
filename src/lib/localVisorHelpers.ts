export const LOCAL_VISOR_DRAG_THRESHOLD_PX = 6;
export const LOCAL_VISOR_CLOSE_TIMEOUT_MS = 2000;
export const LOCAL_VISOR_EDGE_PADDING_PX = 12;
export const LOCAL_VISOR_REACTIVATE_SIZE_PX = 48;

export interface LocalVisorSize {
  width: number;
  height: number;
}

export interface LocalVisorPosition {
  x: number;
  y: number;
}

export function computeLocalVisorSize(
  boundsWidth: number,
  boundsHeight: number,
): LocalVisorSize {
  const safeW = Math.max(160, boundsWidth);
  const safeH = Math.max(200, boundsHeight);
  const isLandscape = safeW > safeH;

  if (isLandscape) {
    const height = Math.round(Math.max(88, Math.min(136, safeH * 0.34)));
    const width = Math.round(height * (4 / 3));
    return {
      width: Math.min(width, Math.round(safeW * 0.28)),
      height,
    };
  }

  const width = Math.round(Math.max(92, Math.min(124, safeW * 0.29)));
  const height = Math.round(Math.min(width * 1.4, safeH * 0.28));
  return { width, height };
}

export function clampLocalVisorPosition(params: {
  x: number;
  y: number;
  itemWidth: number;
  itemHeight: number;
  boundsWidth: number;
  boundsHeight: number;
  paddingPx?: number;
  minTopPx?: number;
}): LocalVisorPosition {
  const padding = params.paddingPx ?? LOCAL_VISOR_EDGE_PADDING_PX;
  const minX = padding;
  const minY = Math.max(padding, params.minTopPx ?? padding);
  const maxX = Math.max(minX, params.boundsWidth - params.itemWidth - padding);
  const maxY = Math.max(minY, params.boundsHeight - params.itemHeight - padding);

  return {
    x: Math.round(Math.min(maxX, Math.max(minX, params.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, params.y))),
  };
}

export function computeInitialLocalVisorPosition(params: {
  boundsWidth: number;
  boundsHeight: number;
  itemWidth: number;
  itemHeight: number;
  paddingPx?: number;
  topOffsetPx?: number;
}): LocalVisorPosition {
  const padding = params.paddingPx ?? LOCAL_VISOR_EDGE_PADDING_PX;
  const topOffset = Math.max(padding, params.topOffsetPx ?? 96);
  return clampLocalVisorPosition({
    x: params.boundsWidth - params.itemWidth - padding,
    y: topOffset,
    itemWidth: params.itemWidth,
    itemHeight: params.itemHeight,
    boundsWidth: params.boundsWidth,
    boundsHeight: params.boundsHeight,
    paddingPx: padding,
    minTopPx: padding,
  });
}

export function computeReactivationButtonPosition(params: {
  visorX: number;
  visorY: number;
  visorWidth: number;
  buttonSize?: number;
  boundsWidth: number;
  boundsHeight: number;
  paddingPx?: number;
}): LocalVisorPosition {
  const buttonSize = params.buttonSize ?? LOCAL_VISOR_REACTIVATE_SIZE_PX;
  const padding = params.paddingPx ?? LOCAL_VISOR_EDGE_PADDING_PX;
  return clampLocalVisorPosition({
    x: params.visorX + params.visorWidth - buttonSize,
    y: params.visorY,
    itemWidth: buttonSize,
    itemHeight: buttonSize,
    boundsWidth: params.boundsWidth,
    boundsHeight: params.boundsHeight,
    paddingPx: padding,
    minTopPx: padding,
  });
}

export function isLocalVisorDragMove(
  dx: number,
  dy: number,
  thresholdPx: number = LOCAL_VISOR_DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(dx, dy) > thresholdPx;
}
