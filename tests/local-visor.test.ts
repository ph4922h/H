import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LOCAL_VISOR_CLOSE_TIMEOUT_MS,
  LOCAL_VISOR_EDGE_PADDING_PX,
  LOCAL_VISOR_REACTIVATE_SIZE_PX,
  clampLocalVisorPosition,
  computeInitialLocalVisorPosition,
  computeLocalVisorSize,
  computeReactivationButtonPosition,
  isLocalVisorDragMove,
} from '../src/lib/localVisorHelpers.ts';

describe('local camera visor geometry and interactions', () => {
  it('places visor initially in the top-right corner within bounds on portrait and landscape', () => {
    for (const [w, h] of [
      [390, 844],
      [360, 740],
      [844, 390],
      [1024, 768],
    ]) {
      const size = computeLocalVisorSize(w, h);
      const pos = computeInitialLocalVisorPosition({
        boundsWidth: w,
        boundsHeight: h,
        itemWidth: size.width,
        itemHeight: size.height,
        topOffsetPx: 96,
      });
      assert.equal(pos.x, w - size.width - LOCAL_VISOR_EDGE_PADDING_PX);
      assert.ok(pos.y >= LOCAL_VISOR_EDGE_PADDING_PX);
      assert.ok(pos.x + size.width <= w - LOCAL_VISOR_EDGE_PADDING_PX);
      assert.ok(pos.y + size.height <= h - LOCAL_VISOR_EDGE_PADDING_PX);
    }
  });

  it('clamps dragged coordinates strictly inside visible screen bounds', () => {
    const clampedTopLeft = clampLocalVisorPosition({
      x: -120,
      y: -80,
      itemWidth: 110,
      itemHeight: 150,
      boundsWidth: 390,
      boundsHeight: 844,
    });
    assert.deepEqual(clampedTopLeft, {
      x: LOCAL_VISOR_EDGE_PADDING_PX,
      y: LOCAL_VISOR_EDGE_PADDING_PX,
    });

    const clampedBottomRight = clampLocalVisorPosition({
      x: 999,
      y: 1200,
      itemWidth: 110,
      itemHeight: 150,
      boundsWidth: 390,
      boundsHeight: 844,
    });
    assert.deepEqual(clampedBottomRight, {
      x: 390 - 110 - LOCAL_VISOR_EDGE_PADDING_PX,
      y: 844 - 150 - LOCAL_VISOR_EDGE_PADDING_PX,
    });
  });

  it('anchors reactivation button to visor top-right edge inside bounds', () => {
    const btnPos = computeReactivationButtonPosition({
      visorX: 268,
      visorY: 96,
      visorWidth: 110,
      boundsWidth: 390,
      boundsHeight: 844,
    });
    assert.equal(btnPos.x, 268 + 110 - LOCAL_VISOR_REACTIVATE_SIZE_PX);
    assert.equal(btnPos.y, 96);
  });

  it('distinguishes tap from drag using threshold and keeps 2s X timeout', () => {
    assert.equal(isLocalVisorDragMove(0, 0), false);
    assert.equal(isLocalVisorDragMove(3, 4), false); // hypot = 5 <= 6
    assert.equal(isLocalVisorDragMove(5, 5), true); // hypot = 7.07 > 6
    assert.equal(LOCAL_VISOR_CLOSE_TIMEOUT_MS, 2000);
  });

  it('reuses existing localStream, applies blur/transparent poster on switch, frameless thick X, fixed reactivate below switch, and blue mic/volume order', () => {
    const visorSrc = fs.readFileSync(
      new URL('../src/components/LocalCameraPipVisor.tsx', import.meta.url),
      'utf8',
    );
    assert.doesNotMatch(visorSrc, /getUserMedia\s*\(/);
    assert.match(visorSrc, /TRANSPARENT_POSTER_GIF/);
    assert.match(visorSrc, /backdrop-blur-md/);
    assert.match(visorSrc, /switchingCamera/);
    assert.match(visorSrc, /local_camera_visor_close/);
    assert.match(visorSrc, /bg-transparent border-0/);
    assert.match(visorSrc, /strokeWidth=\{3\}/);

    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewerSrc, /local_camera_visor_reactivate/);
    assert.match(viewerSrc, /video_call_mic_toggle/);
    assert.match(viewerSrc, /video_call_volume_toggle/);
    assert.ok(
      viewerSrc.indexOf('video_call_mic_toggle') <
        viewerSrc.indexOf('video_call_volume_toggle'),
      'Volume button must appear to the right of Mic button',
    );
    assert.doesNotMatch(viewerSrc, /MicOff[\s\S]{0,120}amber/);
    assert.doesNotMatch(viewerSrc, /VolumeX[\s\S]{0,120}amber/);
    assert.match(viewerSrc, /chunkCount\s*\?\?\s*0\)\s*>\s*1/);
    assert.match(viewerSrc, /LocalCameraPipVisor/);
  });
});
