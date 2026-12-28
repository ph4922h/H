import { useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { X } from 'lucide-react';
import {
  LOCAL_VISOR_CLOSE_TIMEOUT_MS,
  LOCAL_VISOR_EDGE_PADDING_PX,
  clampLocalVisorPosition,
  computeInitialLocalVisorPosition,
  computeLocalVisorSize,
  isLocalVisorDragMove,
  type LocalVisorPosition,
} from '../lib/localVisorHelpers';

const TRANSPARENT_POSTER_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface LocalCameraPipVisorProps {
  stream: MediaStream | null;
  facingMode?: 'user' | 'environment';
  switchingCamera?: boolean;
  disabled: boolean;
  onDisable: () => void;
  hiddenForPip?: boolean;
  topOffsetPx?: number;
}

/**
 * Ícone de reativação do visor local baseado exclusivamente no contorno
 * de pessoa com câmera anexado como referência, pintado com o azul do H.
 */
export function PersonCameraOutlineIcon({
  className = 'w-6 h-6',
  slashed = false,
}: {
  className?: string;
  slashed?: boolean;
}) {
  const maskId = useId();
  const slashMaskId = useId();
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="28" height="28" fill="white" />
          <path
            d="M12.2 15.2H14.5L15.4 13.4H21.2L22.1 15.2H24.4A3.1 3.1 0 0 1 27.5 18.3V23.4A3.1 3.1 0 0 1 24.4 26.5H12.2A3.1 3.1 0 0 1 9.1 23.4V18.3A3.1 3.1 0 0 1 12.2 15.2Z"
            fill="black"
          />
          {slashed ? (
            <line x1="3.5" y1="3.5" x2="24.5" y2="24.5" stroke="black" strokeWidth="4.2" strokeLinecap="round" />
          ) : null}
        </mask>
        <mask id={slashMaskId}>
          <rect x="0" y="0" width="28" height="28" fill="white" />
          {slashed ? (
            <line x1="3.5" y1="3.5" x2="24.5" y2="24.5" stroke="black" strokeWidth="4.2" strokeLinecap="round" />
          ) : null}
        </mask>
      </defs>

      {/* Pessoa (somente contorno) com recorte limpo onde a câmera e o risco sobrepõem */}
      <g mask={`url(#${maskId})`} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11.2" cy="7.2" r="4.5" />
        <path d="M2.8 22.8C2.8 17.5 6.5 14.3 11.2 14.3C14.7 14.3 17.7 16.0 19.0 19.0" />
      </g>

      {/* Câmera sobreposta no canto inferior direito */}
      <g mask={`url(#${slashMaskId})`} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13.0 16.4H15.2L16.0 14.6H20.6L21.4 16.4H23.6A1.9 1.9 0 0 1 25.5 18.3V22.8A1.9 1.9 0 0 1 23.6 24.7H13.0A1.9 1.9 0 0 1 11.1 22.8V18.3A1.9 1.9 0 0 1 13.0 16.4Z" />
        <circle cx="18.3" cy="20.5" r="2.2" />
      </g>

      {slashed ? (
        <line
          x1="3.5"
          y1="3.5"
          x2="24.5"
          y2="24.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}

function readSafeViewportBounds(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 390, height: 844 };
  }
  const width = window.visualViewport?.width ?? window.innerWidth;
  const height = window.visualViewport?.height ?? window.innerHeight;
  return {
    width: Math.max(160, Math.round(width)),
    height: Math.max(200, Math.round(height)),
  };
}

function readHeaderSafeTopOffset(): number {
  if (typeof window === 'undefined') return 96;
  const topBtn = document.querySelector<HTMLElement>('[data-pip-top-anchor="true"]');
  if (topBtn) {
    const rect = topBtn.getBoundingClientRect();
    if (rect.top > 0) {
      return Math.round(rect.top);
    }
    if (rect.bottom > 0) {
      return Math.round(rect.bottom + 12);
    }
  }
  return 96;
}

function readAnchorLeftTopPosition(params: {
  itemWidth: number;
  itemHeight: number;
  boundsWidth: number;
  boundsHeight: number;
  paddingPx?: number;
}): LocalVisorPosition | null {
  if (typeof window === 'undefined') return null;
  const anchor = document.querySelector<HTMLElement>('[data-pip-top-anchor="true"]');
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || rect.left <= 0) return null;
  const padding = params.paddingPx ?? LOCAL_VISOR_EDGE_PADDING_PX;
  return clampLocalVisorPosition({
    x: Math.round(rect.left - params.itemWidth - padding),
    y: Math.round(rect.top),
    itemWidth: params.itemWidth,
    itemHeight: params.itemHeight,
    boundsWidth: params.boundsWidth,
    boundsHeight: params.boundsHeight,
    paddingPx: padding,
    minTopPx: padding,
  });
}

function captureVideoFrameDataUrl(video: HTMLVideoElement | null): string | null {
  if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) return null;
  try {
    const canvas = document.createElement('canvas');
    const maxDim = 240;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.65);
  } catch {
    return null;
  }
}

export function LocalCameraPipVisor({
  stream,
  facingMode = 'user',
  switchingCamera = false,
  disabled,
  onDisable,
  hiddenForPip = false,
  topOffsetPx,
}: LocalCameraPipVisorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const closeArmedRef = useRef(false);
  const closeRevealedAtRef = useRef(0);
  const hasUserMovedRef = useRef(false);
  const prevSwitchingRef = useRef(switchingCamera);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const [bounds, setBounds] = useState<{ width: number; height: number }>(() =>
    readSafeViewportBounds(),
  );
  const visorSize = computeLocalVisorSize(bounds.width, bounds.height);

  const [position, setPosition] = useState<LocalVisorPosition>(() => {
    const initialBounds = readSafeViewportBounds();
    const initialSize = computeLocalVisorSize(initialBounds.width, initialBounds.height);
    const anchored = readAnchorLeftTopPosition({
      itemWidth: initialSize.width,
      itemHeight: initialSize.height,
      boundsWidth: initialBounds.width,
      boundsHeight: initialBounds.height,
    });
    if (anchored) return anchored;
    return computeInitialLocalVisorPosition({
      boundsWidth: initialBounds.width,
      boundsHeight: initialBounds.height,
      itemWidth: initialSize.width,
      itemHeight: initialSize.height,
      topOffsetPx: topOffsetPx ?? readHeaderSafeTopOffset(),
    });
  });

  const [showClose, setShowClose] = useState(false);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [frozenFrame, setFrozenFrame] = useState<{
    url: string;
    mirrored: boolean;
  } | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleHideClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setShowClose(false);
      closeTimerRef.current = null;
    }, LOCAL_VISOR_CLOSE_TIMEOUT_MS);
  }, [clearCloseTimer]);

  const hideCloseNow = useCallback(() => {
    clearCloseTimer();
    closeArmedRef.current = false;
    setShowClose(false);
  }, [clearCloseTimer]);

  // Limpa timer ao desmontar ou entrar em PiP / desativar
  useEffect(() => {
    if (hiddenForPip || disabled) {
      hideCloseNow();
      dragStateRef.current = null;
    }
    return () => clearCloseTimer();
  }, [clearCloseTimer, disabled, hiddenForPip, hideCloseNow]);

  // Captura o último frame ao iniciar troca de câmera para exibir Blur suave sem ícone de play cinza
  useEffect(() => {
    const wasSwitching = prevSwitchingRef.current;
    prevSwitchingRef.current = switchingCamera;
    if (switchingCamera && !wasSwitching) {
      const snap = captureVideoFrameDataUrl(videoRef.current);
      if (snap) {
        setFrozenFrame({ url: snap, mirrored: facingMode === 'user' });
      }
      setHasFirstFrame(false);
      try {
        videoRef.current?.pause();
      } catch {
        // Ignora caso o elemento ainda não esteja pronto
      }
    } else if (!switchingCamera && wasSwitching) {
      const el = videoRef.current;
      if (el && stream) {
        if (el.videoWidth > 0 && el.videoHeight > 0) {
          setHasFirstFrame(true);
          setFrozenFrame(null);
        }
        void el.play().catch(() => {});
      }
    }
  }, [facingMode, stream, switchingCamera]);

  // Atualiza dimensões e re-enquadra posição ao redimensionar ou girar a tela
  useEffect(() => {
    const syncBounds = () => {
      const nextBounds = readSafeViewportBounds();
      const nextSize = computeLocalVisorSize(nextBounds.width, nextBounds.height);
      const safeTop = topOffsetPx ?? readHeaderSafeTopOffset();
      setBounds(nextBounds);
      setPosition((prev) => {
        if (!hasUserMovedRef.current) {
          const anchored = readAnchorLeftTopPosition({
            itemWidth: nextSize.width,
            itemHeight: nextSize.height,
            boundsWidth: nextBounds.width,
            boundsHeight: nextBounds.height,
          });
          if (anchored) return anchored;
          return computeInitialLocalVisorPosition({
            boundsWidth: nextBounds.width,
            boundsHeight: nextBounds.height,
            itemWidth: nextSize.width,
            itemHeight: nextSize.height,
            topOffsetPx: safeTop,
          });
        }
        return clampLocalVisorPosition({
          x: prev.x,
          y: prev.y,
          itemWidth: nextSize.width,
          itemHeight: nextSize.height,
          boundsWidth: nextBounds.width,
          boundsHeight: nextBounds.height,
          paddingPx: LOCAL_VISOR_EDGE_PADDING_PX,
        });
      });
    };

    syncBounds();
    const rafId = window.requestAnimationFrame(syncBounds);
    window.addEventListener('resize', syncBounds);
    window.addEventListener('orientationchange', syncBounds);
    window.visualViewport?.addEventListener('resize', syncBounds);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('orientationchange', syncBounds);
      window.visualViewport?.removeEventListener('resize', syncBounds);
    };
  }, [topOffsetPx]);

  // Reaproveita o stream local existente (nunca chama getUserMedia) e aguarda frame real
  useEffect(() => {
    if (hiddenForPip || disabled) return;
    const el = videoRef.current;
    if (!el) return;

    if (el.srcObject !== stream) {
      el.srcObject = stream;
      setHasFirstFrame(false);
    }

    const syncTrackState = () => {
      const tracks = stream?.getVideoTracks() ?? [];
      const live = tracks.some((t) => t.readyState === 'live' && t.enabled);
      setHasLiveVideo(live);
      if (!live) {
        setHasFirstFrame(false);
      }
    };

    const handleFrameReady = () => {
      syncTrackState();
      if (el.videoWidth > 0 && el.videoHeight > 0 && !switchingCamera) {
        setHasFirstFrame(true);
        setFrozenFrame(null);
      }
    };

    syncTrackState();
    if (!switchingCamera && stream) {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFirstFrame(true);
        setFrozenFrame(null);
      }
      void el.play().catch(() => {});
    }

    el.addEventListener('loadedmetadata', handleFrameReady);
    el.addEventListener('loadeddata', handleFrameReady);
    el.addEventListener('canplay', handleFrameReady);
    el.addEventListener('playing', handleFrameReady);
    el.addEventListener('resize', handleFrameReady);
    el.addEventListener('timeupdate', handleFrameReady);

    const videoTracks = stream?.getVideoTracks() ?? [];
    videoTracks.forEach((track) => {
      track.addEventListener('ended', syncTrackState);
      track.addEventListener('mute', syncTrackState);
      track.addEventListener('unmute', handleFrameReady);
    });

    return () => {
      el.removeEventListener('loadedmetadata', handleFrameReady);
      el.removeEventListener('loadeddata', handleFrameReady);
      el.removeEventListener('canplay', handleFrameReady);
      el.removeEventListener('playing', handleFrameReady);
      el.removeEventListener('resize', handleFrameReady);
      el.removeEventListener('timeupdate', handleFrameReady);
      videoTracks.forEach((track) => {
        track.removeEventListener('ended', syncTrackState);
        track.removeEventListener('mute', syncTrackState);
        track.removeEventListener('unmute', handleFrameReady);
      });
    };
  }, [disabled, hiddenForPip, stream, switchingCamera]);

  // Fecha o botão X imediatamente ao tocar fora do visor
  useEffect(() => {
    if (!showClose || disabled || hiddenForPip) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current?.contains(target)) {
        return;
      }
      hideCloseNow();
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
    };
  }, [disabled, hiddenForPip, hideCloseNow, showClose]);

  // Oculta em PiP ou quando desativado (botão fixo de reativação fica no cabeçalho)
  if (hiddenForPip || disabled) {
    return null;
  }

  const clampedPos = clampLocalVisorPosition({
    x: position.x,
    y: position.y,
    itemWidth: visorSize.width,
    itemHeight: visorSize.height,
    boundsWidth: bounds.width,
    boundsHeight: bounds.height,
  });

  const showLiveFrame = hasLiveVideo && hasFirstFrame && !switchingCamera;
  const showSwitchBlur = switchingCamera || (hasLiveVideo && !hasFirstFrame);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    dragStateRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: clampedPos.x,
      originY: clampedPos.y,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Captura opcional em alguns navegadores
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.moved && isLocalVisorDragMove(dx, dy)) {
      drag.moved = true;
    }
    if (drag.moved) {
      hasUserMovedRef.current = true;
      setPosition(
        clampLocalVisorPosition({
          x: drag.originX + dx,
          y: drag.originY + dy,
          itemWidth: visorSize.width,
          itemHeight: visorSize.height,
          boundsWidth: bounds.width,
          boundsHeight: bounds.height,
        }),
      );
    }
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragStateRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Liberação opcional
    }
    if (!cancelled && !drag.moved) {
      closeArmedRef.current = false;
      if (!showClose) {
        closeRevealedAtRef.current = performance.now();
      }
      setShowClose(true);
      scheduleHideClose();
    }
  };

  const handleCloseButtonPointerUp = (
    event: ReactPointerEvent<HTMLButtonElement> | ReactMouseEvent<HTMLButtonElement>,
  ) => {
    event.stopPropagation();
  };

  return (
    <div
      ref={containerRef}
      data-pip-hide="true"
      data-testid="local_camera_visor"
      role="region"
      aria-label="Visor da minha câmera"
      style={{
        left: `${clampedPos.x}px`,
        top: `${clampedPos.y}px`,
        width: `${visorSize.width}px`,
        height: `${visorSize.height}px`,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(event) => finishPointer(event, false)}
      onPointerCancel={(event) => finishPointer(event, true)}
      onClick={(event) => event.stopPropagation()}
      className="fixed z-30 rounded-2xl overflow-hidden bg-black border border-white/25 shadow-2xl touch-none select-none cursor-grab active:cursor-grabbing"
    >
      <video
        ref={videoRef}
        poster={TRANSPARENT_POSTER_GIF}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover block pointer-events-none transition-opacity duration-150 ${
          facingMode === 'user' ? 'scale-x-[-1]' : ''
        } ${showLiveFrame ? 'opacity-100' : 'opacity-0'}`}
      />

      {/* Quadro congelado com Blur suave (20%) durante a troca de câmera */}
      {showSwitchBlur && frozenFrame ? (
        <img
          src={frozenFrame.url}
          alt=""
          aria-hidden="true"
          className={`absolute inset-0 w-full h-full object-cover scale-105 blur-[2px] pointer-events-none ${
            frozenFrame.mirrored ? 'scale-x-[-1]' : ''
          }`}
        />
      ) : null}

      {/* Véu de blur de 20% na troca de câmera */}
      {showSwitchBlur ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-black/20 backdrop-blur-[2px] pointer-events-none"
        />
      ) : null}

      {/* Blur de 20% sobre todo o visor enquanto o X estiver visível */}
      {showClose ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[5] bg-black/20 backdrop-blur-[2px] pointer-events-none transition-opacity duration-150"
        />
      ) : null}

      {showClose ? (
        <button
          type="button"
          data-testid="local_camera_visor_close"
          aria-label="Ocultar visor da minha câmera"
          title="Ocultar minha câmera"
          onPointerDown={(event) => {
            event.stopPropagation();
            // Arma fechamento somente após novo toque intencional com o X já visível
            if (showClose && performance.now() - closeRevealedAtRef.current >= 180) {
              closeArmedRef.current = true;
            }
          }}
          onPointerCancel={(event) => {
            event.stopPropagation();
            closeArmedRef.current = false;
          }}
          onPointerUp={handleCloseButtonPointerUp}
          onClick={(event) => {
            event.stopPropagation();
            const isArmed =
              showClose &&
              closeArmedRef.current &&
              performance.now() - closeRevealedAtRef.current >= 180;
            closeArmedRef.current = false;
            if (!isArmed) {
              return;
            }
            hideCloseNow();
            onDisable();
          }}
          className="absolute top-0 right-0 z-10 min-h-[44px] min-w-[44px] flex items-start justify-end p-2 bg-transparent border-0 cursor-pointer"
        >
          <X
            className="w-6 h-6 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]"
            strokeWidth={3}
            aria-hidden="true"
          />
        </button>
      ) : null}
    </div>
  );
}
