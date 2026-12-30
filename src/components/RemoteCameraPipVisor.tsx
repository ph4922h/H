import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Loader2, Volume2, VolumeX, X } from 'lucide-react';
import {
  LOCAL_VISOR_CLOSE_TIMEOUT_MS,
  clampLocalVisorPosition,
  computeInitialLocalVisorPosition,
  computeLocalVisorSize,
  isLocalVisorDragMove,
  type LocalVisorPosition,
  type LocalVisorSize,
} from '../lib/localVisorHelpers';

const TRANSPARENT_POSTER_GIF =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

interface RemoteCameraPipVisorProps {
  stream: MediaStream | null;
  active: boolean;
  onClose: () => void;
  hiddenForPip?: boolean;
}

export function RemoteCameraPipVisor({
  stream,
  active,
  onClose,
  hiddenForPip = false,
}: RemoteCameraPipVisorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const hasUserMovedRef = useRef(false);
  const hasUserResizedRef = useRef(false);
  const closeArmedRef = useRef(false);
  const audioArmedRef = useRef(false);
  const closeRevealedAtRef = useRef(0);
  const suppressTapUntilRef = useRef(0);
  const activePointersRef = useRef<Map<number, { clientX: number; clientY: number }>>(
    new Map(),
  );
  const pinchStateRef = useRef<{
    startDist: number;
    startWidth: number;
    startHeight: number;
    aspect: number;
  } | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const [bounds, setBounds] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));
  const [visorSize, setVisorSize] = useState<LocalVisorSize>(() =>
    computeLocalVisorSize(
      typeof window !== 'undefined' ? window.innerWidth : 390,
      typeof window !== 'undefined' ? window.innerHeight : 844,
    ),
  );
  const [position, setPosition] = useState<LocalVisorPosition>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    const size = computeLocalVisorSize(w, h);
    return computeInitialLocalVisorPosition({
      boundsWidth: w,
      boundsHeight: h,
      itemWidth: size.width,
      itemHeight: size.height,
      topOffsetPx: 96,
    });
  });

  const [showClose, setShowClose] = useState(false);
  const [audioMuted, setAudioMuted] = useState(false);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const audioMutedRef = useRef(audioMuted);
  audioMutedRef.current = audioMuted;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const hideCloseNow = useCallback(() => {
    clearHideTimer();
    closeArmedRef.current = false;
    audioArmedRef.current = false;
    setShowClose(false);
  }, [clearHideTimer]);

  const scheduleHideClose = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      closeArmedRef.current = false;
      audioArmedRef.current = false;
      setShowClose(false);
    }, LOCAL_VISOR_CLOSE_TIMEOUT_MS);
  }, [clearHideTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
    };
  }, [clearHideTimer]);

  useEffect(() => {
    if (!active) {
      hasUserMovedRef.current = false;
      hasUserResizedRef.current = false;
      activePointersRef.current.clear();
      pinchStateRef.current = null;
      dragStateRef.current = null;
      suppressTapUntilRef.current = 0;
      hideCloseNow();
      setAudioMuted(false);
      setHasFirstFrame(false);
      if (typeof window !== 'undefined') {
        setVisorSize(computeLocalVisorSize(window.innerWidth, window.innerHeight));
      }
    }
  }, [active, hideCloseNow]);

  useEffect(() => {
    const updateBounds = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setBounds({ width: w, height: h });
      setVisorSize((prevSize) => {
        const nextSize = (() => {
          if (!hasUserResizedRef.current) {
            return computeLocalVisorSize(w, h);
          }
          const maxW = Math.max(96, Math.min(w - 24, 360));
          const maxH = Math.max(96, h - 24);
          const aspect = prevSize.width > 0 ? prevSize.height / prevSize.width : 4 / 3;
          let targetW = Math.min(maxW, Math.max(96, prevSize.width));
          let targetH = Math.round(targetW * aspect);
          if (targetH > maxH) {
            targetH = maxH;
            targetW = Math.max(96, Math.round(targetH / aspect));
          }
          return { width: Math.round(targetW), height: Math.round(targetH) };
        })();
        setPosition((prev) => {
          if (!hasUserMovedRef.current) {
            return computeInitialLocalVisorPosition({
              boundsWidth: w,
              boundsHeight: h,
              itemWidth: nextSize.width,
              itemHeight: nextSize.height,
              topOffsetPx: 96,
            });
          }
          return clampLocalVisorPosition({
            x: prev.x,
            y: prev.y,
            itemWidth: nextSize.width,
            itemHeight: nextSize.height,
            boundsWidth: w,
            boundsHeight: h,
          });
        });
        return nextSize;
      });
    };

    updateBounds();
    window.addEventListener('resize', updateBounds);
    window.addEventListener('orientationchange', updateBounds);
    return () => {
      window.removeEventListener('resize', updateBounds);
      window.removeEventListener('orientationchange', updateBounds);
    };
  }, []);

  useEffect(() => {
    if (!active || hiddenForPip) return;
    const el = videoRef.current;
    if (!el) return;

    let framePollTimer: number | null = null;
    let attachedTrackListeners: Array<{
      track: MediaStreamTrack;
      onEnded: () => void;
      onUnmute: () => void;
    }> = [];

    const clearFramePoll = () => {
      if (framePollTimer !== null) {
        window.clearInterval(framePollTimer);
        framePollTimer = null;
      }
    };

    const detachTrackListeners = () => {
      attachedTrackListeners.forEach(({ track, onEnded, onUnmute }) => {
        track.removeEventListener('ended', onEnded);
        track.removeEventListener('unmute', onUnmute);
      });
      attachedTrackListeners = [];
    };

    const handleFrameReady = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFirstFrame(true);
        clearFramePoll();
      }
    };

    const ensurePlaybackBound = () => {
      const videoTracks =
        stream?.getVideoTracks().filter((t) => t.readyState !== 'ended') ?? [];
      if (!stream || videoTracks.length === 0) {
        if (el.srcObject !== stream) {
          el.srcObject = stream;
        }
        setHasFirstFrame(false);
        detachTrackListeners();
        clearFramePoll();
        return;
      }

      const tryPlayVideo = () => {
        el.muted = audioMutedRef.current;
        void el.play().catch(() => {
          if (!el.muted) {
            el.muted = true;
            setAudioMuted(true);
            void el.play().catch(() => {});
          }
        });
      };

      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = audioMutedRef.current;
      el.autoplay = true;
      el.playsInline = true;

      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFirstFrame(true);
        clearFramePoll();
      } else if (framePollTimer === null) {
        framePollTimer = window.setInterval(() => {
          if (el.videoWidth > 0 && el.videoHeight > 0) {
            setHasFirstFrame(true);
            clearFramePoll();
            return;
          }
          if (el.paused) {
            tryPlayVideo();
          }
        }, 200);
      }
      tryPlayVideo();

      detachTrackListeners();
      videoTracks.forEach((track) => {
        const onEnded = () => {
          setHasFirstFrame(false);
        };
        const onUnmute = () => {
          void el.play().catch(() => {});
          handleFrameReady();
        };
        track.addEventListener('ended', onEnded);
        track.addEventListener('unmute', onUnmute);
        attachedTrackListeners.push({ track, onEnded, onUnmute });
      });
    };

    const handleStreamTracksChanged = () => {
      ensurePlaybackBound();
    };

    el.addEventListener('loadedmetadata', handleFrameReady);
    el.addEventListener('loadeddata', handleFrameReady);
    el.addEventListener('canplay', handleFrameReady);
    el.addEventListener('playing', handleFrameReady);
    el.addEventListener('resize', handleFrameReady);
    el.addEventListener('timeupdate', handleFrameReady);

    if (stream) {
      stream.addEventListener('addtrack', handleStreamTracksChanged);
      stream.addEventListener('removetrack', handleStreamTracksChanged);
    }

    ensurePlaybackBound();

    return () => {
      clearFramePoll();
      detachTrackListeners();
      el.removeEventListener('loadedmetadata', handleFrameReady);
      el.removeEventListener('loadeddata', handleFrameReady);
      el.removeEventListener('canplay', handleFrameReady);
      el.removeEventListener('playing', handleFrameReady);
      el.removeEventListener('resize', handleFrameReady);
      el.removeEventListener('timeupdate', handleFrameReady);
      if (stream) {
        stream.removeEventListener('addtrack', handleStreamTracksChanged);
        stream.removeEventListener('removetrack', handleStreamTracksChanged);
      }
    };
  }, [active, hiddenForPip, stream]);

  useEffect(() => {
    if (!showClose || !active || hiddenForPip) return;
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
  }, [active, hiddenForPip, hideCloseNow, showClose]);

  useEffect(() => {
    if (!active || hiddenForPip) return;
    const el = videoRef.current;
    if (!el) return;
    el.muted = audioMuted;
    if (!audioMuted && stream) {
      void el.play().catch(() => {
        el.muted = true;
        setAudioMuted(true);
      });
    }
  }, [active, audioMuted, hiddenForPip, stream]);

  if (!active || hiddenForPip) {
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

  const getPinchMetrics = () => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return null;
    const dx = pts[1].clientX - pts[0].clientX;
    const dy = pts[1].clientY - pts[0].clientY;
    return {
      dist: Math.hypot(dx, dy),
      midX: (pts[0].clientX + pts[1].clientX) / 2,
      midY: (pts[0].clientY + pts[1].clientY) / 2,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    activePointersRef.current.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
    });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Captura opcional em alguns navegadores
    }

    if (activePointersRef.current.size >= 2) {
      const metrics = getPinchMetrics();
      if (metrics && metrics.dist >= 12) {
        dragStateRef.current = null;
        pinchStateRef.current = {
          startDist: metrics.dist,
          startWidth: visorSize.width,
          startHeight: visorSize.height,
          aspect: visorSize.width > 0 ? visorSize.height / visorSize.width : 4 / 3,
        };
        suppressTapUntilRef.current = performance.now() + 300;
      }
      return;
    }

    dragStateRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: clampedPos.x,
      originY: clampedPos.y,
      moved: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, {
        clientX: event.clientX,
        clientY: event.clientY,
      });
    }

    const pinch = pinchStateRef.current;
    if (pinch && activePointersRef.current.size >= 2) {
      event.stopPropagation();
      const metrics = getPinchMetrics();
      if (!metrics || metrics.dist < 8 || pinch.startDist < 8) return;
      const scale = metrics.dist / pinch.startDist;
      const maxWidth = Math.max(96, Math.min(bounds.width - 24, 360));
      const maxHeight = Math.max(96, bounds.height - 24);
      let nextWidth = Math.min(maxWidth, Math.max(96, pinch.startWidth * scale));
      let nextHeight = nextWidth * pinch.aspect;
      if (nextHeight > maxHeight) {
        nextHeight = maxHeight;
        nextWidth = Math.max(96, nextHeight / pinch.aspect);
      }
      const roundedW = Math.round(nextWidth);
      const roundedH = Math.round(nextHeight);
      hasUserResizedRef.current = true;
      hasUserMovedRef.current = true;
      suppressTapUntilRef.current = performance.now() + 300;
      setVisorSize({ width: roundedW, height: roundedH });
      setPosition(
        clampLocalVisorPosition({
          x: metrics.midX - roundedW / 2,
          y: metrics.midY - roundedH / 2,
          itemWidth: roundedW,
          itemHeight: roundedH,
          boundsWidth: bounds.width,
          boundsHeight: bounds.height,
        }),
      );
      return;
    }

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
    activePointersRef.current.delete(event.pointerId);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Liberação opcional
    }

    if (pinchStateRef.current) {
      event.stopPropagation();
      if (activePointersRef.current.size < 2) {
        pinchStateRef.current = null;
        dragStateRef.current = null;
        suppressTapUntilRef.current = performance.now() + 260;
      }
      return;
    }

    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragStateRef.current = null;
    if (
      !cancelled &&
      !drag.moved &&
      performance.now() >= suppressTapUntilRef.current
    ) {
      closeArmedRef.current = false;
      audioArmedRef.current = false;
      if (!showClose) {
        closeRevealedAtRef.current = performance.now();
      }
      setShowClose(true);
      scheduleHideClose();
    }
  };

  const handleToggleAudio = () => {
    const next = !audioMutedRef.current;
    audioMutedRef.current = next;
    setAudioMuted(next);
    const el = videoRef.current;
    if (el) {
      el.muted = next;
      if (!next && stream) {
        void el.play().catch(() => {
          el.muted = true;
          audioMutedRef.current = true;
          setAudioMuted(true);
        });
      }
    }
    scheduleHideClose();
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
      data-testid="remote_camera_pip_visor"
      role="region"
      aria-label="Câmera flutuante do outro aparelho"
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
        muted={audioMuted}
        className={`w-full h-full object-cover block pointer-events-none transition-opacity duration-150 ${
          hasFirstFrame ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {!hasFirstFrame ? (
        <div
          aria-live="polite"
          className="absolute inset-0 bg-black flex items-center justify-center pointer-events-none"
        >
          <Loader2
            className="w-6 h-6 animate-spin text-[var(--color-accent)]"
            aria-label="Conectando câmera"
          />
        </div>
      ) : null}

      {showClose ? (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-[5] bg-black/20 backdrop-blur-[2px] pointer-events-none transition-opacity duration-150"
        />
      ) : null}

      {showClose ? (
        <button
          type="button"
          data-testid="remote_camera_pip_audio_toggle"
          aria-label={audioMuted ? 'Ativar áudio da câmera' : 'Silenciar áudio da câmera'}
          aria-pressed={audioMuted}
          title={audioMuted ? 'Ativar áudio da câmera' : 'Silenciar áudio da câmera'}
          onPointerDown={(event) => {
            event.stopPropagation();
            if (showClose && performance.now() - closeRevealedAtRef.current >= 180) {
              audioArmedRef.current = true;
            }
          }}
          onPointerCancel={(event) => {
            event.stopPropagation();
            audioArmedRef.current = false;
          }}
          onPointerUp={handleCloseButtonPointerUp}
          onClick={(event) => {
            event.stopPropagation();
            const isArmed =
              showClose &&
              audioArmedRef.current &&
              performance.now() - closeRevealedAtRef.current >= 180;
            audioArmedRef.current = false;
            if (!isArmed) {
              return;
            }
            handleToggleAudio();
          }}
          className="absolute top-0 left-0 z-10 min-h-[44px] min-w-[44px] flex items-start justify-start p-2 bg-transparent border-0 cursor-pointer"
        >
          {audioMuted ? (
            <VolumeX
              className="w-6 h-6 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]"
              strokeWidth={2.5}
              aria-hidden="true"
            />
          ) : (
            <Volume2
              className="w-6 h-6 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]"
              strokeWidth={2.5}
              aria-hidden="true"
            />
          )}
        </button>
      ) : null}

      {showClose ? (
        <button
          type="button"
          data-testid="remote_camera_pip_close"
          aria-label="Desativar câmera flutuante do outro aparelho"
          title="Desativar câmera"
          onPointerDown={(event) => {
            event.stopPropagation();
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
            onClose();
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
