import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PictureInPicture2,
  RotateCw,
  Send,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  describeRtcPhaseLabel,
  hasVideoFrameAdvanced,
  mergePastedMessageText,
  type PeerConnPhase,
  type ScreenRecoveryState,
} from '../lib/rtcHelpers';
import type { SignalDoc } from '../services/webrtcService';
import { formatSafeFirebaseError } from '../lib/firebase';
import { useKeyboardOffset } from '../lib/useKeyboardOffset';
import { DeviceLockStatusIcon } from './DeviceLockStatusIcon';
import { LocalCameraPipVisor, PersonCameraOutlineIcon } from './LocalCameraPipVisor';
import { RemoteCameraPipVisor } from './RemoteCameraPipVisor';

export function RemoteTouchControlIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Dois anéis concêntricos de toque ao redor da ponta do indicador */}
      <path d="M 8.5 8.1 A 2.9 2.9 0 1 1 12.5 8.1" />
      <path d="M 8.4 10.6 A 4.9 4.9 0 1 1 12.6 10.6" />
      {/* Indicador apontando para cima + polegar à esquerda + dedos dobrados e palma */}
      <path d="M9.2 14.8V6.5a1.3 1.3 0 0 1 2.6 0v5.1" />
      <path d="M11.8 11.4a1.2 1.2 0 0 1 2.4.1v1.4" />
      <path d="M14.2 12.3a1.2 1.2 0 0 1 2.4.1v1.3" />
      <path d="M16.6 13.2a1.15 1.15 0 0 1 2.3.2v3.3c0 3.1-2.2 5.3-5.2 5.3-2.4 0-4.2-1.2-5.4-3.4l-2.3-4.1a1.25 1.25 0 0 1 2.15-1.25l1.05 1.55" />
    </svg>
  );
}

interface FullscreenScreenViewerProps {
  stream: MediaStream | null;
  label?: string;
  isScreenShare?: boolean;
  isRemoteLocked?: boolean;
  lockStatusLabel?: string;
  recoveryState?: ScreenRecoveryState;
  onFramesConfirmed?: () => void;
  onGetInboundFramesDecoded?: () => Promise<number>;
  onRetryReconnect?: () => void;
  isInPictureInPicture?: boolean;
  pipSupported?: boolean;
  onEnterPip?: (aspectWidth?: number, aspectHeight?: number) => void;
  onVideoDimensionsChange?: (width: number, height: number) => void;
  messageSignal?: SignalDoc | null;
  myUid?: string | null;
  onSendMessage?: (text: string) => Promise<void>;
  onCancelPendingMessage?: () => Promise<void>;
  showCameraControls?: boolean;
  controlsReady?: boolean;
  controlFeedback?: string | null;
  connectionPhase?: PeerConnPhase;
  localStream?: MediaStream | null;
  localFacingMode?: 'user' | 'environment';
  micMuted?: boolean;
  onToggleMic?: () => void;
  hasLocalCamera?: boolean;
  switchingLocalCamera?: boolean;
  onSwitchLocalCamera?: () => void;
  localCameraMuted?: boolean;
  onToggleLocalCamera?: () => void;
  onSwitchCamera?: () => void;
  remoteCameraStream?: MediaStream | null;
  remoteCameraPipActive?: boolean;
  onToggleRemoteCameraPip?: () => void;
  remoteControlAvailable?: boolean | null;
  remoteControlFeedback?: string | null;
  onSendRemoteTouch?: (
    payload:
      | { type: 'remote_control_ping' }
      | { type: 'remote_tap'; x: number; y: number }
      | { type: 'remote_swipe'; points: Array<[number, number]>; durationMs: number }
      | { type: 'remote_nav'; action: 'back' | 'home' | 'recents' },
  ) => boolean;
  onExit: () => void;
}

export function FullscreenScreenViewer({
  stream,
  label = 'Transmissão em tela cheia',
  isScreenShare = false,
  isRemoteLocked = false,
  lockStatusLabel,
  recoveryState = 'idle',
  onFramesConfirmed,
  onGetInboundFramesDecoded,
  onRetryReconnect,
  isInPictureInPicture = false,
  pipSupported = false,
  onEnterPip,
  onVideoDimensionsChange,
  messageSignal = null,
  myUid = null,
  onSendMessage,
  onCancelPendingMessage,
  showCameraControls = false,
  controlsReady = false,
  controlFeedback = null,
  connectionPhase = 'connected',
  localStream = null,
  localFacingMode = 'user',
  micMuted = false,
  onToggleMic,
  hasLocalCamera = false,
  switchingLocalCamera = false,
  onSwitchLocalCamera,
  localCameraMuted = false,
  onToggleLocalCamera,
  onSwitchCamera,
  remoteCameraStream = null,
  remoteCameraPipActive = false,
  onToggleRemoteCameraPip,
  remoteControlAvailable: _remoteControlAvailable = null,
  remoteControlFeedback = null,
  onSendRemoteTouch,
  onExit,
}: FullscreenScreenViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [localVisorDisabled, setLocalVisorDisabled] = useState(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [remoteControlActive, setRemoteControlActive] = useState(false);
  const [screenControlsCollapsed, setScreenControlsCollapsed] = useState(false);
  const touchGestureRef = useRef<{
    pointerId: number;
    startTime: number;
    startClientX: number;
    startClientY: number;
    points: Array<[number, number]>;
    movedPx: number;
  } | null>(null);
  const remoteMutedRef = useRef(remoteMuted);
  remoteMutedRef.current = remoteMuted;

  // Caixa compacta de mensagem durante a transmissão de tela
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [cancelingMessage, setCancelingMessage] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const keyboardOffsetPx = useKeyboardOffset();

  const onFramesConfirmedRef = useRef(onFramesConfirmed);
  const onGetInboundFramesDecodedRef = useRef(onGetInboundFramesDecoded);
  const onVideoDimensionsChangeRef = useRef(onVideoDimensionsChange);
  const lastReportedDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const prevInPipRef = useRef(isInPictureInPicture);
  onFramesConfirmedRef.current = onFramesConfirmed;
  onGetInboundFramesDecodedRef.current = onGetInboundFramesDecoded;
  onVideoDimensionsChangeRef.current = onVideoDimensionsChange;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    el.srcObject = stream;
    el.muted = showCameraControls ? remoteMutedRef.current : true;

    if (!stream) {
      setHasFirstFrame(false);
      return;
    }
    setHasFirstFrame(false);

    let cancelled = false;
    let confirmedThisStream = false;
    let baselineTotalFrames = 0;
    let baselineDecoded = 0;
    let rvfcFired = false;
    let frameCallbackId: number | null = null;

    const getCurrentPlaybackFrames = (): number => {
      const videoAny = el as HTMLVideoElement & {
        getVideoPlaybackQuality?: () => { totalVideoFrames?: number };
      };
      return videoAny.getVideoPlaybackQuality?.()?.totalVideoFrames ?? 0;
    };

    baselineTotalFrames = getCurrentPlaybackFrames();

    const tryConfirmDecodedFrames = async () => {
      if (cancelled || confirmedThisStream) return;
      const decoded = onGetInboundFramesDecodedRef.current
        ? await onGetInboundFramesDecodedRef.current()
        : 0;
      if (cancelled || confirmedThisStream) return;

      const currentTotal = getCurrentPlaybackFrames();
      const advanced = hasVideoFrameAdvanced({
        videoWidth: el.videoWidth,
        videoHeight: el.videoHeight,
        totalVideoFrames: currentTotal,
        baselineTotalVideoFrames: baselineTotalFrames,
        framesDecoded: decoded,
        baselineFramesDecoded: baselineDecoded,
        videoFrameCallbackFired: rvfcFired,
      });

      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFirstFrame(true);
        const last = lastReportedDimsRef.current;
        if (last.w !== el.videoWidth || last.h !== el.videoHeight) {
          lastReportedDimsRef.current = { w: el.videoWidth, h: el.videoHeight };
          onVideoDimensionsChangeRef.current?.(el.videoWidth, el.videoHeight);
        }
      }

      if (advanced) {
        confirmedThisStream = true;
        onFramesConfirmedRef.current?.();
      }
    };

    void (async () => {
      baselineDecoded = onGetInboundFramesDecodedRef.current
        ? await onGetInboundFramesDecodedRef.current()
        : 0;
      if (!cancelled) {
        void tryConfirmDecodedFrames();
      }
    })();

    const onVideoEvent = () => {
      void tryConfirmDecodedFrames();
    };

    el.addEventListener('loadedmetadata', onVideoEvent);
    el.addEventListener('loadeddata', onVideoEvent);
    el.addEventListener('canplay', onVideoEvent);
    el.addEventListener('playing', onVideoEvent);
    el.addEventListener('resize', onVideoEvent);
    el.addEventListener('timeupdate', onVideoEvent);
    const onTrackEnded = () => {
      if (!cancelled) setHasFirstFrame(false);
    };
    stream.getVideoTracks().forEach((vt) => {
      vt.addEventListener('ended', onTrackEnded);
    });

    void el.play().catch(() => {
      el.muted = true;
      if (showCameraControls) {
        setRemoteMuted(true);
      }
      void el.play().catch(() => {});
    });

    const videoWithRvfc = el as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
      frameCallbackId = videoWithRvfc.requestVideoFrameCallback(() => {
        rvfcFired = true;
        void tryConfirmDecodedFrames();
      });
    }

    const statsInterval = window.setInterval(() => {
      if (!confirmedThisStream) {
        void tryConfirmDecodedFrames();
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearInterval(statsInterval);
      el.removeEventListener('loadedmetadata', onVideoEvent);
      el.removeEventListener('loadeddata', onVideoEvent);
      el.removeEventListener('canplay', onVideoEvent);
      el.removeEventListener('playing', onVideoEvent);
      el.removeEventListener('resize', onVideoEvent);
      el.removeEventListener('timeupdate', onVideoEvent);
      stream.getVideoTracks().forEach((vt) => {
        vt.removeEventListener('ended', onTrackEnded);
      });
      if (
        frameCallbackId !== null &&
        typeof videoWithRvfc.cancelVideoFrameCallback === 'function'
      ) {
        videoWithRvfc.cancelVideoFrameCallback(frameCallbackId);
      }
    };
  }, [stream, showCameraControls]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = showCameraControls ? remoteMuted : true;
    if (showCameraControls && !remoteMuted && stream && el.paused) {
      void el.play().catch(() => {});
    }
  }, [remoteMuted, showCameraControls, stream]);

  useEffect(() => {
    const wasInPip = prevInPipRef.current;
    prevInPipRef.current = isInPictureInPicture;
    if (isInPictureInPicture) {
      setMessageOpen(false);
    } else if (wasInPip) {
      setControlsVisible(true);
    }
    const el = videoRef.current;
    if (el && stream && el.paused) {
      void el.play().catch(() => {});
    }
  }, [isInPictureInPicture, stream]);



  useEffect(() => {
    if (!isScreenShare || isTimedOut || isInPictureInPicture) {
      setScreenControlsCollapsed(false);
    }
  }, [isInPictureInPicture, isScreenShare, isTimedOut]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (messageOpen) {
          setMessageOpen(false);
        } else {
          onExit();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [messageOpen, onExit]);

  const handleSurfaceClick = () => {
    if (isInPictureInPicture) return;
    if (!isTimedOut) {
      const el = videoRef.current;
      if (el && el.paused && stream) {
        void el.play().catch(() => {});
      }
    }
    setControlsVisible((prev) => !prev);
  };

  const handleMessagePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData?.getData('text') ?? '';
    if (!pasted) return;
    event.preventDefault();
    const el = event.currentTarget;
    const start = el.selectionStart ?? messageText.length;
    const end = el.selectionEnd ?? start;
    const { nextText, nextCursor } = mergePastedMessageText({
      currentText: messageText,
      pastedText: pasted,
      selectionStart: start,
      selectionEnd: end,
    });
    setMessageText(nextText);
    if (messageError) setMessageError(null);
    window.requestAnimationFrame(() => {
      const target = messageInputRef.current;
      if (target) {
        target.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleMessageSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = messageText.trim();
    if (!cleaned || !onSendMessage || sendingMessage) return;
    setSendingMessage(true);
    setMessageError(null);
    try {
      await onSendMessage(cleaned);
      setMessageText('');
    } catch (err) {
      setMessageError(
        formatSafeFirebaseError(err, 'Falha ao enviar mensagem.'),
      );
    } finally {
      setSendingMessage(false);
    }
  };

  const handleCancelPending = async () => {
    if (!onCancelPendingMessage || cancelingMessage) return;
    setCancelingMessage(true);
    setMessageError(null);
    try {
      await onCancelPendingMessage();
    } catch (err) {
      setMessageError(
        formatSafeFirebaseError(err, 'Falha ao cancelar mensagem.'),
      );
    } finally {
      setCancelingMessage(false);
    }
  };

  const supportsRecoveryUi = isScreenShare || showCameraControls;
  const isConnectionDead =
    connectionPhase === 'failed' || connectionPhase === 'closed';
  const isTimedOut =
    supportsRecoveryUi &&
    (recoveryState === 'timed_out' ||
      (recoveryState === 'idle' && isConnectionDead));
  const isReconnecting =
    supportsRecoveryUi &&
    !isTimedOut &&
    (recoveryState === 'reconnecting' ||
      connectionPhase === 'connecting' ||
      connectionPhase === 'reconnecting');
  const showBlackScreen = !hasFirstFrame || isTimedOut || isReconnecting;
  const showStatusPill =
    !isInPictureInPicture &&
    !showBlackScreen &&
    !isTimedOut &&
    (connectionPhase === 'connecting' || connectionPhase === 'reconnecting');

  const isMyActiveMessage =
    Boolean(myUid) &&
    messageSignal?.fromUid === myUid &&
    (Boolean(messageSignal?.messageText) || (messageSignal?.chunkCount ?? 0) > 1);
  const canCancelPending =
    isMyActiveMessage && messageSignal?.status === 'ringing';

  const hideOverlayForCollapsed =
    isScreenShare && screenControlsCollapsed && !isTimedOut && !showBlackScreen;

  const showBottomControls =
    !isInPictureInPicture &&
    ((showCameraControls && !isTimedOut) || isScreenShare);

  const handleToggleScreenControlsCollapsed = () => {
    setScreenControlsCollapsed((prev) => {
      const next = !prev;
      if (next) {
        setMessageOpen(false);
      } else {
        setControlsVisible(true);
      }
      return next;
    });
  };

  const handleToggleRemoteVolume = () => {
    const next = !remoteMuted;
    setRemoteMuted(next);
    const el = videoRef.current;
    if (el) {
      el.muted = next;
      if (!next && stream) {
        void el.play().catch(() => {
          el.muted = true;
          setRemoteMuted(true);
        });
      }
    }
  };

  const mapClientToVideoNorm = (clientX: number, clientY: number): [number, number] | null => {
    const el = videoRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vw = el.videoWidth > 0 ? el.videoWidth : rect.width;
    const vh = el.videoHeight > 0 ? el.videoHeight : rect.height;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const renderedW = vw * scale;
    const renderedH = vh * scale;
    const offsetX = rect.left + (rect.width - renderedW) / 2;
    const offsetY = rect.top + (rect.height - renderedH) / 2;
    const nx = (clientX - offsetX) / renderedW;
    const ny = (clientY - offsetY) / renderedH;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  };

  const handleRemotePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!remoteControlActive || !isScreenShare || isInPictureInPicture || showBlackScreen || !onSendRemoteTouch) {
      return;
    }
    const norm = mapClientToVideoNorm(event.clientX, event.clientY);
    if (!norm) return;
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    touchGestureRef.current = {
      pointerId: event.pointerId,
      startTime: Date.now(),
      startClientX: event.clientX,
      startClientY: event.clientY,
      points: [norm],
      movedPx: 0,
    };
  };

  const handleRemotePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = touchGestureRef.current;
    if (!g || g.pointerId !== event.pointerId) return;
    const norm = mapClientToVideoNorm(event.clientX, event.clientY);
    if (!norm) return;
    const dx = event.clientX - g.startClientX;
    const dy = event.clientY - g.startClientY;
    const dist = Math.hypot(dx, dy);
    if (dist > g.movedPx) g.movedPx = dist;
    const prev = g.points[g.points.length - 1];
    if (!prev || Math.hypot(norm[0] - prev[0], norm[1] - prev[1]) >= 0.015) {
      if (g.points.length < 24) {
        g.points.push(norm);
      } else {
        g.points[g.points.length - 1] = norm;
      }
    }
  };

  const handleRemotePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = touchGestureRef.current;
    if (!g || g.pointerId !== event.pointerId) return;
    touchGestureRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const endNorm = mapClientToVideoNorm(event.clientX, event.clientY) ?? g.points[g.points.length - 1];
    if (!onSendRemoteTouch || !endNorm) return;
    if (g.movedPx < 10) {
      onSendRemoteTouch({ type: 'remote_tap', x: endNorm[0], y: endNorm[1] });
    } else {
      const pts = g.points.slice();
      const last = pts[pts.length - 1];
      if (!last || last[0] !== endNorm[0] || last[1] !== endNorm[1]) {
        pts.push(endNorm);
      }
      const durationMs = Math.max(80, Math.min(1200, Date.now() - g.startTime));
      onSendRemoteTouch({ type: 'remote_swipe', points: pts, durationMs });
    }
  };

  const handleToggleRemoteControl = () => {
    setRemoteControlActive((prev) => {
      const next = !prev;
      if (next) {
        setControlsVisible(true);
        onSendRemoteTouch?.({ type: 'remote_control_ping' });
      }
      return next;
    });
  };

  const handleEnterPipClick = () => {
    const el = videoRef.current;
    const w = el && el.videoWidth > 0 ? el.videoWidth : 9;
    const h = el && el.videoHeight > 0 ? el.videoHeight : 16;
    onEnterPip?.(w, h);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={handleSurfaceClick}
      data-pip-root="true"
      className={`fixed inset-0 z-[60] h-full w-full bg-black flex items-center justify-center overflow-hidden select-none touch-manipulation ${
        isInPictureInPicture ? 'p-0 m-0 border-0' : 'p-1 sm:p-1.5'
      }`}
    >
      {isScreenShare && remoteControlActive && !isInPictureInPicture && !showBlackScreen ? (
        <div
          data-testid="screen_share_remote_touch_layer"
          onPointerDown={handleRemotePointerDown}
          onPointerMove={handleRemotePointerMove}
          onPointerUp={handleRemotePointerUp}
          onPointerCancel={() => {
            touchGestureRef.current = null;
          }}
          onClick={(event) => event.stopPropagation()}
          className="fixed inset-0 z-[10] touch-none cursor-crosshair"
        />
      ) : null}

      <video
        ref={videoRef}
        data-pip-video="true"
        poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
        autoPlay
        playsInline
        muted={showCameraControls ? remoteMuted : true}
        className={`w-full h-full object-contain block pointer-events-none ${
          showBlackScreen ? 'opacity-0' : 'opacity-100'
        }`}
      />

      {/* Tela completamente preta sempre que não há imagem real ao vivo (sem play cinza / sem frame antigo) */}
      {showBlackScreen ? (
        <div
          aria-live="polite"
          className="fixed inset-0 z-[5] bg-black flex items-center justify-center"
        >
          {isTimedOut && !isInPictureInPicture && onRetryReconnect ? (
            <div
              data-pip-hide="true"
              className="flex flex-col items-center justify-center gap-5"
            >
              {isScreenShare && isRemoteLocked ? (
                <div
                  data-testid="screen_share_lock_badge"
                  onClick={(event) => event.stopPropagation()}
                >
                  <DeviceLockStatusIcon
                    kind="locked"
                    label={lockStatusLabel || 'Dispositivo bloqueado'}
                    size="lg"
                    className="pointer-events-none"
                  />
                </div>
              ) : null}
              <button
                type="button"
                data-pip-hide="true"
                onClick={(event) => {
                  event.stopPropagation();
                  onRetryReconnect();
                }}
                aria-label="Recarregar"
                className="min-h-[72px] min-w-[112px] bg-transparent text-white flex flex-col items-center justify-center gap-2.5 cursor-pointer"
              >
                <RotateCw className="w-8 h-8 text-[var(--color-accent)]" aria-hidden="true" />
                <span className="text-xs font-medium text-white">Recarregar</span>
              </button>
            </div>
          ) : isReconnecting && !isInPictureInPicture ? (
            <Loader2
              data-pip-hide="true"
              className="w-7 h-7 animate-spin text-[var(--color-accent)]"
              aria-label="Reconectando"
            />
          ) : null}
        </div>
      ) : null}

      {/* Visor flutuante arrastável da câmera local do H durante chamadas de vídeo */}
      {showCameraControls && hasLocalCamera && localStream ? (
        <LocalCameraPipVisor
          stream={localStream}
          facingMode={localFacingMode}
          switchingCamera={switchingLocalCamera}
          disabled={localVisorDisabled}
          onDisable={() => setLocalVisorDisabled(true)}
          hiddenForPip={isInPictureInPicture}
        />
      ) : null}

      {/* Visor flutuante arrastável da câmera do E durante transmissão de tela */}
      {isScreenShare && remoteCameraPipActive && onToggleRemoteCameraPip ? (
        <RemoteCameraPipVisor
          stream={remoteCameraStream}
          active={remoteCameraPipActive}
          onClose={onToggleRemoteCameraPip}
          hiddenForPip={isInPictureInPicture}
        />
      ) : null}

      {/* Cabeçalho ocultado automaticamente no modo Picture-in-Picture */}
      {!isInPictureInPicture ? (
        <div
          data-pip-hide="true"
          data-pip-top-bar="true"
          style={{ top: 'max(2.25rem, calc(env(safe-area-inset-top) + 1rem))' }}
          className="fixed inset-x-4 z-20 flex items-start justify-between gap-3 pointer-events-none"
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onExit();
            }}
            aria-label="Sair e encerrar"
            title="Voltar e encerrar"
            className={`min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 ${
              (controlsVisible || showBlackScreen) && !hideOverlayForCollapsed
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            <ArrowLeft className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
          </button>

          {showStatusPill && !hideOverlayForCollapsed ? (
            <div
              role="status"
              aria-live="polite"
              className="px-3.5 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-medium truncate bg-black/70 border-amber-300/40 text-amber-200"
            >
              {isReconnecting
                ? 'Reconectando…'
                : describeRtcPhaseLabel(connectionPhase)}
            </div>
          ) : (
            <span className="flex-1" aria-hidden="true" />
          )}

          {showCameraControls && hasLocalCamera && !isTimedOut ? (
            <div className="flex flex-col items-end gap-3 shrink-0">
              {onSwitchLocalCamera ? (
                <button
                  type="button"
                  data-pip-top-anchor="true"
                  disabled={switchingLocalCamera}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSwitchLocalCamera();
                  }}
                  aria-label="Inverter câmera deste aparelho"
                  title="Inverter câmera deste aparelho"
                  className={`min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                    controlsVisible || showBlackScreen
                      ? 'opacity-100 pointer-events-auto'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <SwitchCamera className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
              ) : (
                <span data-pip-top-anchor="true" className="w-12 h-12 shrink-0" aria-hidden="true" />
              )}

              {onToggleLocalCamera ? (
                <button
                  type="button"
                  data-testid="toggle_local_camera_e_visor_button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleLocalCamera();
                  }}
                  aria-label={
                    localCameraMuted
                      ? 'Ativar minha câmera no visor do App E'
                      : 'Desativar minha câmera no visor do App E'
                  }
                  title={
                    localCameraMuted
                      ? 'Ativar câmera no App E'
                      : 'Desativar câmera no App E'
                  }
                  className={`min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-[var(--color-accent)] flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 ${
                    controlsVisible || showBlackScreen
                      ? 'opacity-100 pointer-events-auto'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  {localCameraMuted ? (
                    <VideoOff className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <Video className="w-5 h-5" aria-hidden="true" />
                  )}
                </button>
              ) : null}
              {localStream ? (
                <button
                  type="button"
                  data-testid="local_camera_visor_reactivate"
                  aria-label={
                    localVisorDisabled
                      ? 'Mostrar visor da minha câmera'
                      : 'Ocultar visor da minha câmera'
                  }
                  title={localVisorDisabled ? 'Mostrar minha câmera' : 'Ocultar minha câmera'}
                  onClick={(event) => {
                    event.stopPropagation();
                    setLocalVisorDisabled((prev) => !prev);
                  }}
                  className={`min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-[var(--color-accent)] flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 ${
                    controlsVisible || showBlackScreen
                      ? 'opacity-100 pointer-events-auto'
                      : 'opacity-0 pointer-events-none'
                  }`}
                >
                  <PersonCameraOutlineIcon
                    className="w-6 h-6 text-[var(--color-accent)]"
                    slashed={localVisorDisabled}
                  />
                </button>
              ) : null}
            </div>
          ) : (
            <span className="w-12 shrink-0" aria-hidden="true" />
          )}
        </div>
      ) : null}

      {/* Botões de navegação Android no modo toque (descem ao extremo inferior quando os controles estão ocultos; voltam à posição natural ao reexibir) */}
      {isScreenShare && remoteControlActive && !isInPictureInPicture && !isTimedOut && !showBlackScreen ? (
        <div
          style={{
            bottom: screenControlsCollapsed
              ? 'max(0.125rem, env(safe-area-inset-bottom))'
              : messageOpen && keyboardOffsetPx === 0
                ? 'max(9.25rem, calc(env(safe-area-inset-bottom) + 8.5rem))'
                : 'max(5.25rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
          }}
          data-pip-hide="true"
          data-testid="screen_share_android_nav_bar"
          className={`fixed inset-x-4 z-25 flex items-center justify-center pointer-events-none transition-[bottom] duration-200 ${
            remoteCameraPipActive ? 'gap-4' : 'gap-9'
          }`}
        >
          <button
            type="button"
            data-testid="remote_nav_back"
            onClick={(event) => {
              event.stopPropagation();
              onSendRemoteTouch?.({ type: 'remote_nav', action: 'back' });
            }}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label="Voltar no dispositivo E"
            className="pointer-events-auto min-h-[48px] min-w-[48px] p-0 m-0 bg-transparent border-0 shadow-none hover:bg-transparent active:bg-transparent focus:bg-transparent focus:outline-none focus-visible:!outline-none transition-none active:scale-100 active:opacity-100 hover:opacity-100 text-[var(--color-accent)] flex items-center justify-center cursor-pointer select-none"
            style={{ WebkitTapHighlightColor: 'transparent', outline: 'none', boxShadow: 'none' }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" className="w-6 h-6 pointer-events-none" aria-hidden="true">
              <path d="M16.5 4.8 L6.2 12 L16.5 19.2 Z" />
            </svg>
          </button>
          <button
            type="button"
            data-testid="remote_nav_home"
            onClick={(event) => {
              event.stopPropagation();
              onSendRemoteTouch?.({ type: 'remote_nav', action: 'home' });
            }}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label="Tela inicial do dispositivo E"
            className="pointer-events-auto min-h-[48px] min-w-[48px] p-0 m-0 bg-transparent border-0 shadow-none hover:bg-transparent active:bg-transparent focus:bg-transparent focus:outline-none focus-visible:!outline-none transition-none active:scale-100 active:opacity-100 hover:opacity-100 text-[var(--color-accent)] flex items-center justify-center cursor-pointer select-none"
            style={{ WebkitTapHighlightColor: 'transparent', outline: 'none', boxShadow: 'none' }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-6 h-6 pointer-events-none" aria-hidden="true">
              <circle cx="12" cy="12" r="7.2" />
            </svg>
          </button>
          <button
            type="button"
            data-testid="remote_nav_recents"
            onClick={(event) => {
              event.stopPropagation();
              onSendRemoteTouch?.({ type: 'remote_nav', action: 'recents' });
            }}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label="Apps recentes do dispositivo E"
            className="pointer-events-auto min-h-[48px] min-w-[48px] p-0 m-0 bg-transparent border-0 shadow-none hover:bg-transparent active:bg-transparent focus:bg-transparent focus:outline-none focus-visible:!outline-none transition-none active:scale-100 active:opacity-100 hover:opacity-100 text-[var(--color-accent)] flex items-center justify-center cursor-pointer select-none"
            style={{ WebkitTapHighlightColor: 'transparent', outline: 'none', boxShadow: 'none' }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="w-6 h-6 pointer-events-none" aria-hidden="true">
              <rect x="5" y="5" width="14" height="14" rx="2.4" />
            </svg>
          </button>
        </div>
      ) : null}

      {/* Somente o campo de mensagem (+ enviar e X) sobe para ficar visível acima do teclado */}
      {(isScreenShare || showCameraControls) && messageOpen && !isInPictureInPicture && !isTimedOut && !hideOverlayForCollapsed ? (
        <div
          style={{
            bottom: keyboardOffsetPx > 0
              ? `${keyboardOffsetPx + 8}px`
              : 'max(5.25rem, calc(env(safe-area-inset-bottom) + 4.5rem))',
          }}
          data-pip-hide="true"
          className="fixed inset-x-4 z-30 flex flex-col items-center gap-1.5 pointer-events-auto"
          onClick={(event) => event.stopPropagation()}
        >
          {messageError ? (
            <p className="w-fit max-w-[min(100%,28rem)] max-h-24 overflow-y-auto text-[11px] leading-snug text-amber-300 bg-[#11141B]/95 px-3.5 py-1.5 rounded-2xl text-center break-words [overflow-wrap:anywhere]">
              {messageError}
            </p>
          ) : canCancelPending ? (
            <button
              type="button"
              disabled={cancelingMessage}
              onClick={() => void handleCancelPending()}
              aria-label="Remover mensagem"
              className="min-h-[36px] bg-[#11141B]/95 px-3.5 py-1 rounded-full text-[11px] font-medium text-red-500 hover:text-red-400 cursor-pointer disabled:opacity-50 shadow-lg transition-colors"
            >
              Remover mensagem
            </button>
          ) : null}

          <form
            onSubmit={(event) => void handleMessageSubmit(event)}
            className="w-full max-w-md flex items-center gap-2"
          >
            <input
              ref={messageInputRef}
              type="text"
              autoFocus
              value={messageText}
              onPaste={handleMessagePaste}
              onChange={(event) => {
                setMessageText(event.target.value);
                if (messageError) setMessageError(null);
              }}
              placeholder="Digite aqui…"
              disabled={sendingMessage}
              className="flex-1 min-w-0 min-h-[48px] rounded-full bg-[#11141B] px-4 text-sm text-[#F2F4F8] placeholder:text-[#7C879C] focus:outline-none shadow-xl"
            />
            <button
              type="submit"
              disabled={!messageText.trim() || sendingMessage}
              aria-label="Enviar mensagem"
              title="Enviar mensagem"
              className="min-h-[48px] min-w-[48px] rounded-full bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xl"
            >
              <Send className="w-5 h-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setMessageOpen(false)}
              aria-label="Fechar campo de mensagem"
              title="Fechar"
              className="min-h-[48px] min-w-[48px] rounded-full bg-[#11141B] text-[#C5CDDC] hover:text-white flex items-center justify-center shrink-0 cursor-pointer shadow-xl"
            >
              <X className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
            </button>
          </form>
        </div>
      ) : null}

      {/* Setinha azul no canto inferior esquerdo para recolher/reexibir os botões da transmissão */}
      {isScreenShare && !isInPictureInPicture && !isTimedOut && !showBlackScreen ? (
        <button
          type="button"
          data-pip-hide="true"
          data-testid="screen_share_controls_collapse_toggle"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            handleToggleScreenControlsCollapsed();
          }}
          aria-label={
            screenControlsCollapsed
              ? 'Mostrar botões da transmissão'
              : 'Ocultar botões da transmissão'
          }
          aria-pressed={screenControlsCollapsed}
          title={
            screenControlsCollapsed
              ? 'Mostrar botões da transmissão'
              : 'Ocultar botões da transmissão'
          }
          style={{
            bottom: screenControlsCollapsed
              ? 'max(0.125rem, env(safe-area-inset-bottom))'
              : '1.5rem',
            WebkitTapHighlightColor: 'transparent',
            outline: 'none',
            boxShadow: 'none',
          }}
          className={`fixed left-1 z-30 min-h-[48px] min-w-[48px] p-0 m-0 bg-transparent border-0 shadow-none text-[var(--color-accent)] flex items-center justify-center cursor-pointer select-none transition-[bottom,opacity] duration-200 ${
            controlsVisible || remoteControlActive || screenControlsCollapsed
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <ChevronDown
            className={`w-7 h-7 text-[var(--color-accent)] drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] transition-transform duration-200 ${
              screenControlsCollapsed ? 'rotate-180' : ''
            }`}
            strokeWidth={2.5}
            aria-hidden="true"
          />
        </button>
      ) : null}

      {/* Controles inferiores (ocultos em PiP e no estado de timeout) */}
      {showBottomControls ? (
        <div
          data-pip-hide="true"
          data-testid="screen_share_bottom_controls"
          className={`fixed bottom-6 z-20 flex flex-col items-center gap-2 transition-opacity duration-200 ${
            isScreenShare
              ? 'left-[3.125rem] right-1'
              : 'left-1/2 -translate-x-1/2'
          } ${
            (controlsVisible || (remoteControlActive && !isTimedOut)) && !hideOverlayForCollapsed
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
          onClick={(event) => event.stopPropagation()}
        >
          {showCameraControls && controlFeedback ? (
            <p className="max-w-[calc(100vw-2rem)] px-3 py-1 rounded-2xl bg-black/75 border border-white/15 text-[11px] text-[#C5CDDC] text-center break-words [overflow-wrap:anywhere]">
              {controlFeedback}
            </p>
          ) : null}
          {isScreenShare && remoteControlFeedback ? (
            <p className="max-w-[calc(100vw-2rem)] px-3 py-1 rounded-2xl bg-black/75 border border-white/15 text-[11px] text-[#C5CDDC] text-center break-words [overflow-wrap:anywhere]">
              {remoteControlFeedback}
            </p>
          ) : null}

          <div className={`flex items-center justify-center ${isScreenShare ? 'gap-[3px] min-[380px]:gap-1.5 min-[420px]:gap-3' : 'gap-3'}`}>
            {!isTimedOut && (isScreenShare || showCameraControls) && pipSupported ? (
              <button
                type="button"
                onClick={handleEnterPipClick}
                aria-label="Minimizar transmissão em mini player"
                title="Mini player"
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <PictureInPicture2 className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
              </button>
            ) : null}

            {!isTimedOut && isScreenShare && onSendMessage ? (
              <button
                type="button"
                onClick={() => setMessageOpen((prev) => !prev)}
                aria-label={messageOpen ? 'Fechar mensagem rápida' : 'Enviar mensagem na transmissão'}
                aria-pressed={messageOpen}
                title="Mensagem"
                className={`min-h-[48px] min-w-[48px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                  messageOpen
                    ? 'bg-[#5C94FF] border-[#7AA8FF] text-[#070A10]'
                    : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
                }`}
              >
                <MessageSquare className={`w-5 h-5 ${messageOpen ? 'text-[#070A10]' : 'text-[var(--color-accent)]'}`} aria-hidden="true" />
              </button>
            ) : null}

            {!isTimedOut && isScreenShare && onSendRemoteTouch ? (
              <button
                type="button"
                data-testid="screen_share_remote_control_toggle"
                onClick={handleToggleRemoteControl}
                aria-label={remoteControlActive ? 'Desativar controle por toque' : 'Ativar controle por toque'}
                aria-pressed={remoteControlActive}
                title={remoteControlActive ? 'Desativar controle por toque' : 'Controlar tela do E'}
                className={`min-h-[48px] min-w-[48px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                  remoteControlActive
                    ? 'bg-[#5C94FF] border-[#7AA8FF] text-[#070A10]'
                    : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
                }`}
              >
                <RemoteTouchControlIcon
                  className={`w-5 h-5 ${remoteControlActive ? 'text-[#070A10]' : 'text-[var(--color-accent)]'}`}
                />
              </button>
            ) : null}

            {!isTimedOut && isScreenShare && onToggleMic ? (
              <button
                type="button"
                data-testid="screen_share_mic_toggle"
                onClick={() => onToggleMic()}
                aria-label={micMuted ? 'Ativar meu microfone' : 'Silenciar meu microfone'}
                aria-pressed={micMuted}
                title={micMuted ? 'Ativar meu microfone' : 'Silenciar meu microfone'}
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {micMuted ? (
                  <MicOff className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                ) : (
                  <Mic className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                )}
              </button>
            ) : null}

            {isScreenShare && onToggleRemoteCameraPip ? (
              <div className="flex items-center gap-[3px] min-[380px]:gap-1.5 min-[420px]:gap-3">
                <button
                  type="button"
                  data-testid="screen_share_camera_toggle"
                  onClick={() => onToggleRemoteCameraPip()}
                  aria-label={
                    remoteCameraPipActive
                      ? 'Desativar câmera flutuante do E'
                      : 'Ver câmera do E em mini janela'
                  }
                  aria-pressed={remoteCameraPipActive}
                  title={
                    remoteCameraPipActive
                      ? 'Desativar câmera do E'
                      : 'Câmera do E'
                  }
                  className={`min-h-[48px] min-w-[48px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                    remoteCameraPipActive
                      ? 'bg-[#5C94FF] border-[#7AA8FF] text-[#070A10]'
                      : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
                  }`}
                >
                  {remoteCameraPipActive ? (
                    <Video className="w-5 h-5 text-[#070A10]" aria-hidden="true" />
                  ) : (
                    <VideoOff className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                  )}
                </button>
                {remoteCameraPipActive && onSwitchCamera ? (
                  <button
                    type="button"
                    data-testid="screen_share_camera_switch"
                    disabled={!controlsReady}
                    onClick={() => onSwitchCamera()}
                    aria-label="Inverter câmera em E"
                    title="Inverter câmera em E"
                    className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <SwitchCamera className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ) : null}

            {showCameraControls && onSwitchCamera ? (
              <button
                type="button"
                disabled={!controlsReady}
                onClick={() => onSwitchCamera()}
                aria-label="Inverter câmera em E"
                title="Inverter câmera em E"
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <SwitchCamera className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
              </button>
            ) : null}



            {showCameraControls ? (
              <button
                type="button"
                data-testid="video_call_volume_toggle"
                onClick={handleToggleRemoteVolume}
                aria-label={remoteMuted ? 'Ativar áudio' : 'Silenciar áudio'}
                aria-pressed={remoteMuted}
                title={remoteMuted ? 'Ativar áudio' : 'Silenciar áudio'}
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {remoteMuted ? (
                  <VolumeX className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                )}
              </button>
            ) : null}

            {showCameraControls && onSendMessage ? (
              <button
                type="button"
                data-testid="video_call_message_toggle"
                onClick={() => setMessageOpen((prev) => !prev)}
                aria-label={messageOpen ? 'Fechar mensagem rápida' : 'Enviar mensagem'}
                aria-pressed={messageOpen}
                title="Mensagem"
                className={`min-h-[48px] min-w-[48px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                  messageOpen
                    ? 'bg-[#5C94FF] border-[#7AA8FF] text-[#070A10]'
                    : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
                }`}
              >
                <MessageSquare
                  className={`w-5 h-5 ${messageOpen ? 'text-[#070A10]' : 'text-[var(--color-accent)]'}`}
                  aria-hidden="true"
                />
              </button>
            ) : null}

            {showCameraControls && onToggleMic ? (
              <button
                type="button"
                data-testid="video_call_mic_toggle"
                onClick={() => onToggleMic()}
                aria-label={micMuted ? 'Ativar meu microfone' : 'Silenciar meu microfone'}
                aria-pressed={micMuted}
                title={micMuted ? 'Ativar meu microfone' : 'Silenciar meu microfone'}
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {micMuted ? (
                  <MicOff className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                ) : (
                  <Mic className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
