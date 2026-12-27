import { useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { VideoOff, X } from 'lucide-react';
import {
  LOCAL_VISOR_CLOSE_TIMEOUT_MS,
  LOCAL_VISOR_EDGE_PADDING_PX,
  LOCAL_VISOR_REACTIVATE_SIZE_PX,
  clampLocalVisorPosition,
  computeInitialLocalVisorPosition,
  computeLocalVisorSize,
  computeReactivationButtonPosition,
  isLocalVisorDragMove,
  type LocalVisorPosition,
} from '../lib/localVisorHelpers';

interface LocalCameraPipVisorProps {
  stream: MediaStream | null;
  facingMode?: 'user' | 'environment';
  disabled: boolean;
  onDisable: () => void;
  onEnable: () => void;
  hiddenForPip?: boolean;
  topOffsetPx?: number;
}

/**
 * Ícone de reativação do visor local baseado exclusivamente no contorno
 * de pessoa com câmera anexado como referência, pintado com o azul do H.
 */
function PersonCameraOutlineIcon({ className = 'w-6 h-6' }: { className?: string }) {
  const maskId = useId();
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
        </mask>
      </defs>

      {/* Pessoa (somente contorno) com recorte limpo onde a câmera sobrepõe */}
      <g mask={`url(#${maskId})`} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11.2" cy="7.2" r="4.5" />
        <path d="M2.8 22.8C2.8 17.5 6.5 14.3 11.2 14.3C14.7 14.3 17.7 16.0 19.0 19.0" />
      </g>

      {/* Câmera sobreposta no canto inferior direito */}
      <g stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13.0 16.4H15.2L16.0 14.6H20.6L21.4 16.4H23.6A1.9 1.9 0 0 1 25.5 18.3V22.8A1.9 1.9 0 0 1 23.6 24.7H13.0A1.9 1.9 0 0 1 11.1 22.8V18.3A1.9 1.9 0 0 1 13.0 16.4Z" />
        <circle cx="18.3" cy="20.5" r="2.2" />
      </g>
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
  const topBtn = document.querySelector<HTMLElement>('[data-pip-top-bar="true"]');
  if (topBtn) {
    const rect = topBtn.getBoundingClientRect();
    if (rect.bottom > 0) {
      return Math.round(rect.bottom + 12);
    }
  }
  return 96;
}

export function LocalCameraPipVisor({
  stream,
  facingMode = 'user',
  disabled,
  onDisable,
  onEnable,
  hiddenForPip = false,
  topOffsetPx,
}: LocalCameraPipVisorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const hasUserMovedRef = useRef(false);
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

  // Atualiza dimensões e re-enquadra posição ao redimensionar ou girar a tela
  useEffect(() => {
    const syncBounds = () => {
      const nextBounds = readSafeViewportBounds();
      const nextSize = computeLocalVisorSize(nextBounds.width, nextBounds.height);
      const safeTop = topOffsetPx ?? readHeaderSafeTopOffset();
      setBounds(nextBounds);
      setPosition((prev) => {
        if (!hasUserMovedRef.current) {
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
    window.addEventListener('resize', syncBounds);
    window.addEventListener('orientationchange', syncBounds);
    window.visualViewport?.addEventListener('resize', syncBounds);
    return () => {
      window.removeEventListener('resize', syncBounds);
      window.removeEventListener('orientationchange', syncBounds);
      window.visualViewport?.removeEventListener('resize', syncBounds);
    };
  }, [topOffsetPx]);

  // Reaproveita o stream local existente (nunca chama getUserMedia de novo)
  useEffect(() => {
    if (hiddenForPip || disabled) return;
    const el = videoRef.current;
    if (!el) return;

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    const syncTrackState = () => {
      const tracks = stream?.getVideoTracks() ?? [];
      setHasLiveVideo(tracks.some((t) => t.readyState === 'live' && t.enabled));
    };
    syncTrackState();

    if (stream) {
      void el.play().catch(() => {});
    }

    const videoTracks = stream?.getVideoTracks() ?? [];
    videoTracks.forEach((track) => {
      track.addEventListener('ended', syncTrackState);
      track.addEventListener('mute', syncTrackState);
      track.addEventListener('unmute', syncTrackState);
    });

    return () => {
      videoTracks.forEach((track) => {
        track.removeEventListener('ended', syncTrackState);
        track.removeEventListener('mute', syncTrackState);
        track.removeEventListener('unmute', syncTrackState);
      });
    };
  }, [disabled, hiddenForPip, stream]);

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

  // Em PiP nativo, oculta temporariamente visor e botão de reativação sem perder o estado disabled
  if (hiddenForPip) {
    return null;
  }

  // Visor desativado manualmente: exibe apenas o botão de reativação com o ícone azul de referência
  if (disabled) {
    const btnPos = computeReactivationButtonPosition({
      visorX: position.x,
      visorY: position.y,
      visorWidth: visorSize.width,
      buttonSize: LOCAL_VISOR_REACTIVATE_SIZE_PX,
      boundsWidth: bounds.width,
      boundsHeight: bounds.height,
    });
    return (
      <button
        type="button"
        data-pip-hide="true"
        data-testid="local_camera_visor_reactivate"
        aria-label="Mostrar visor da minha câmera"
        title="Mostrar minha câmera"
        style={{
          left: `${btnPos.x}px`,
          top: `${btnPos.y}px`,
          width: `${LOCAL_VISOR_REACTIVATE_SIZE_PX}px`,
          height: `${LOCAL_VISOR_REACTIVATE_SIZE_PX}px`,
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onEnable();
        }}
        className="fixed z-30 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-[var(--color-accent)] shadow-lg flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
      >
        <PersonCameraOutlineIcon className="w-6 h-6 text-[var(--color-accent)]" />
      </button>
    );
  }

  const clampedPos = clampLocalVisorPosition({
    x: position.x,
    y: position.y,
    itemWidth: visorSize.width,
    itemHeight: visorSize.height,
    boundsWidth: bounds.width,
    boundsHeight: bounds.height,
  });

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
      setShowClose(true);
      scheduleHideClose();
    }
  };

  const handleCloseButtonClick = (event: ReactPointerEvent<HTMLButtonElement> | ReactMouseEvent<HTMLButtonElement>) => {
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
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover block pointer-events-none ${
          facingMode === 'user' ? 'scale-x-[-1]' : ''
        } ${hasLiveVideo ? 'opacity-100' : 'opacity-0'}`}
      />

      {!hasLiveVideo ? (
        <div className="absolute inset-0 bg-[#0D1017] flex items-center justify-center pointer-events-none">
          <VideoOff className="w-5 h-5 text-[#7C879C]" aria-hidden="true" />
        </div>
      ) : null}

      {showClose ? (
        <button
          type="button"
          data-testid="local_camera_visor_close"
          aria-label="Ocultar visor da minha câmera"
          title="Ocultar minha câmera"
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          onPointerUp={handleCloseButtonClick}
          onClick={(event) => {
            event.stopPropagation();
            hideCloseNow();
            onDisable();
          }}
          className="absolute top-0 right-0 z-10 min-h-[40px] min-w-[40px] flex items-start justify-end p-1.5 cursor-pointer"
        >
          <span className="w-6 h-6 rounded-full bg-black/75 border border-white/30 text-white flex items-center justify-center shadow-md backdrop-blur-sm">
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </button>
      ) : null}
    </div>
  );
}
