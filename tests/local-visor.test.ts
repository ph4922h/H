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

  it('enforces 20% blur, ghost-click guard on X, message button in camera view, screen-share camera PiP, and mic modal labels', () => {
    const visorSrc = fs.readFileSync(
      new URL('../src/components/LocalCameraPipVisor.tsx', import.meta.url),
      'utf8',
    );
    assert.doesNotMatch(visorSrc, /getUserMedia\s*\(/);
    assert.match(visorSrc, /TRANSPARENT_POSTER_GIF/);
    assert.match(visorSrc, /backdrop-blur-\[2px\]/);
    assert.match(visorSrc, /bg-black\/20/);
    assert.match(visorSrc, /closeArmedRef/);
    assert.match(visorSrc, /bg-transparent border-0/);
    assert.match(visorSrc, /strokeWidth=\{3\}/);

    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewerSrc, /local_camera_visor_reactivate/);
    assert.match(viewerSrc, /isScreenShare && onToggleMic/);
    assert.match(viewerSrc, /screen_share_mic_toggle/);
    assert.match(viewerSrc, /screen_share_camera_toggle/);
    assert.match(viewerSrc, /screen_share_camera_switch/);
    const remotePipSrc = fs.readFileSync(
      new URL('../src/components/RemoteCameraPipVisor.tsx', import.meta.url),
      'utf8',
    );
    const rtcCheckSrc = fs.readFileSync(
      new URL('../src/hooks/useHeRtcSession.ts', import.meta.url),
      'utf8',
    );
    assert.match(remotePipSrc, /addtrack/);
    assert.match(remotePipSrc, /remote_camera_pip_audio_toggle/);
    assert.match(remotePipSrc, /text-white drop-shadow/);
    assert.doesNotMatch(viewerSrc, /bottom-\[calc\(100%\+12px\)\]/);
    assert.match(viewerSrc, /screen_share_lock_badge/);
    assert.match(rtcCheckSrc, /setRemoteCallStream\(new MediaStream\(inbound\.getTracks\(\)\)\)/);
    assert.match(viewerSrc, /RemoteCameraPipVisor/);
    assert.match(viewerSrc, /Volume2/);
    assert.match(viewerSrc, /VolumeX/);
    assert.match(viewerSrc, /video_call_volume_toggle/);
    assert.match(viewerSrc, /video_call_message_toggle/);
    assert.match(viewerSrc, /video_call_mic_toggle/);
    assert.doesNotMatch(viewerSrc, /video_call_torch_toggle/);
    assert.doesNotMatch(viewerSrc, /FlashlightOnIcon/);
    assert.doesNotMatch(viewerSrc, /showExitModal/);
    const switchIdx = viewerSrc.indexOf('showCameraControls && onSwitchCamera');
    const volIdx = viewerSrc.indexOf('video_call_volume_toggle');
    const msgIdx = viewerSrc.indexOf('video_call_message_toggle');
    const micIdx = viewerSrc.indexOf('video_call_mic_toggle');
    assert.ok(switchIdx > 0 && switchIdx < volIdx && volIdx < msgIdx && msgIdx < micIdx);
    assert.doesNotMatch(viewerSrc, /MicOff[\s\S]{0,120}amber/);

    const modalSrc = fs.readFileSync(
      new URL('../src/components/SimpleActionModals.tsx', import.meta.url),
      'utf8',
    );
    assert.match(modalSrc, /Conectado \$\{formatDurationSeconds\(callDurationSec\)\}/);
    assert.match(modalSrc, /micMuted \? 'Ativar' : 'Silenciar'/);
    assert.doesNotMatch(modalSrc, /MicOff[\s\S]{0,80}amber/);

    const rtcSrc = fs.readFileSync(
      new URL('../src/hooks/useHeRtcSession.ts', import.meta.url),
      'utf8',
    );
    assert.match(rtcSrc, /scheduleBackgroundRetry/);
    assert.match(rtcSrc, /restartIce/);
    const modalUpdatedSrc = fs.readFileSync(
      new URL('../src/components/SimpleActionModals.tsx', import.meta.url),
      'utf8',
    );
    assert.match(modalUpdatedSrc, /w-\[112px\] min-w-\[112px\]/);

    const appUpdatedSrc = fs.readFileSync(
      new URL('../src/App.tsx', import.meta.url),
      'utf8',
    );
    assert.match(appUpdatedSrc, /Localização mais recente confirmada\./);
  });

  it('activates audio call for screen transmission microphone without incoming remote audio', () => {
    const rtcSrc = fs.readFileSync(
      new URL('../src/hooks/useHeRtcSession.ts', import.meta.url),
      'utf8',
    );
    assert.match(rtcSrc, /screenShareMicActive/);
    assert.match(rtcSrc, /isScreenMicSessionRef/);
    assert.match(rtcSrc, /handleToggleScreenShareMic/);
    assert.match(rtcSrc, /handleStartCall\('audio_call',\s*'sendrecv',\s*true\)/);
    assert.match(rtcSrc, /isScreenMicSessionRef\.current\s*&&\s*!isScreenCameraSessionRef\.current\s*&&\s*track\.kind\s*===\s*'audio'/);
    assert.match(rtcSrc, /isScreenCameraSessionRef\.current\s*&&\s*track\.kind\s*===\s*'audio'/);

    const appSrc = fs.readFileSync(
      new URL('../src/App.tsx', import.meta.url),
      'utf8',
    );
    assert.match(appSrc, /handleToggleScreenShareMicWithPermissions/);
    assert.match(appSrc, /micMuted=\{!rtc\.screenShareMicActive\}/);
    assert.match(appSrc, /rtcScreenViewOpenRef\.current\s*\|\|\s*screenShareMicActiveRef\.current\s*\|\|\s*screenShareCameraActiveRef\.current/);

    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewerSrc, /isScreenShare\s*&&\s*onToggleMic\s*\?[\s\S]{0,100}screen_share_mic_toggle/);
    assert.match(viewerSrc, /showCameraControls\s*&&\s*onToggleMic\s*\?[\s\S]{0,100}video_call_mic_toggle/);
  });
  it('keeps local camera visor toggle button always visible during video calls with slash when disabled', () => {
    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.doesNotMatch(viewerSrc, /\{localVisorDisabled && localStream \?/);
    assert.match(viewerSrc, /local_camera_visor_reactivate/);
    assert.match(viewerSrc, /setLocalVisorDisabled\(\(prev\) => !prev\)/);
    assert.match(viewerSrc, /slashed=\{localVisorDisabled\}/);

    const visorSrc = fs.readFileSync(
      new URL('../src/components/LocalCameraPipVisor.tsx', import.meta.url),
      'utf8',
    );
    assert.match(visorSrc, /slashed\?: boolean/);
    assert.match(visorSrc, /x1="3\.5"\s*y1="3\.5"\s*x2="24\.5"\s*y2="24\.5"/);
  });
  it('supports pinch-to-resize and white volume icon in RemoteCameraPipVisor and keeps switch camera visible with message open', () => {
    const pipSrc = fs.readFileSync(
      new URL('../src/components/RemoteCameraPipVisor.tsx', import.meta.url),
      'utf8',
    );
    assert.match(pipSrc, /pinchStateRef/);
    assert.match(pipSrc, /activePointersRef/);
    assert.match(pipSrc, /hasUserResizedRef/);
    assert.match(pipSrc, /<VolumeX\s+className="w-6 h-6 text-white/);
    assert.match(pipSrc, /<Volume2\s+className="w-6 h-6 text-white/);

    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewerSrc, /\{remoteCameraPipActive && onSwitchCamera \?/);
    assert.doesNotMatch(viewerSrc, /remoteCameraPipActive && onSwitchCamera && !messageOpen/);
  });
  it('supports bottom-left blue arrow to hide transmission controls while keeping PiP and moving Android nav bar to bottom edge', () => {
    const viewerSrc = fs.readFileSync(
      new URL('../src/components/FullscreenScreenViewer.tsx', import.meta.url),
      'utf8',
    );
    assert.match(viewerSrc, /data-testid="screen_share_controls_collapse_toggle"/);
    assert.match(viewerSrc, /screenControlsCollapsed/);
    assert.match(viewerSrc, /<ChevronDown/);
    assert.match(viewerSrc, /max\(0\.125rem, env\(safe-area-inset-bottom\)\)/);
    assert.match(viewerSrc, /\!hideOverlayForCollapsed/);
  });
});
