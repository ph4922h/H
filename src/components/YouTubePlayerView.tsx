import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Home,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  RotateCw,
  WifiOff,
  X,
  Youtube,
} from 'lucide-react';
import type { YouTubeRemoteCommand } from '../hooks/useYouTubeSession';
import {
  YOUTUBE_AUTH_PROMPT_TEXT,
  YOUTUBE_AUTH_TIMEOUT_MS,
  YOUTUBE_DRIFT_THRESHOLD_SEC,
  YOUTUBE_PREFERRED_QUALITY,
  YOUTUBE_REFERRER_POLICY,
  mapYouTubeIFrameError,
  shouldSeekForDrift,
  type YouTubeSelectedVideo,
  type YouTubeSignalDoc,
  type YouTubeUiPhase,
} from '../lib/youtubeHelpers';
import {
  addNativePauseListener,
  addNativeYouTubePlayerEventListener,
  destroyNativeYouTubePlayer,
  enterNativeYouTubePictureInPicture,
  getNativeYouTubeEmbedDebugInfo,
  isNativeAndroid,
  mountNativeYouTubePlayer,
  sendNativeYouTubePlayerCommand,
  setNativeYouTubeFullscreenLandscape,
  updateNativeYouTubePlayerLayout,
  type YouTubeEmbedDebugInfo,
} from '../lib/heNativeBridge';

function formatYouTubeEmbedDebugReport(info: YouTubeEmbedDebugInfo): string {
  const lines: string[] = [
    `Método: ${info.loadMethod ?? 'desconhecido'}`,
    `App Host: ${info.appHost}`,
    `Origin: ${info.origin}`,
    `Base URL: ${info.baseUrl ?? info.referer}`,
    `History URL: ${info.historyUrl ?? info.playerPageUrl}`,
    `Referrer-Policy (HTML): ${info.referrerPolicy}`,
    `Erro IFrame: ${info.lastIframeErrorCode ?? 'nenhum'}`,
    `Referer (/embed/): [${info.lastEmbedRefererStatus ?? 'not_observed'}] ${info.lastEmbedReferer ?? 'n/d'}`,
    `Último Referer YT: [${info.lastVerifiedRefererStatus ?? 'not_observed'}] ${info.lastVerifiedHost ?? ''}${info.lastVerifiedPath ?? ''} -> ${info.lastVerifiedReferer ?? 'n/d'}`,
    `Cookies: 1P=${String(Boolean(info.cookiesAccepted))} | 3P=${String(Boolean(info.thirdPartyCookiesAccepted))}`,
    `User-Agent: ${info.userAgent ?? 'n/d'}`,
  ];
  if (info.pageDiag) {
    lines.push(`Página/Iframe: ${info.pageDiag}`);
  }
  if (info.refererEvents && info.refererEvents.length > 0) {
    lines.push('Requisições Referer:', ...info.refererEvents.map((e) => `  - ${e}`));
  }
  if (info.httpErrors && info.httpErrors.length > 0) {
    lines.push('Erros HTTP:', ...info.httpErrors.map((e) => `  - ${e}`));
  }
  if (info.webErrors && info.webErrors.length > 0) {
    lines.push('Erros de rede WebView:', ...info.webErrors.map((e) => `  - ${e}`));
  }
  if (info.consoleMessages && info.consoleMessages.length > 0) {
    lines.push('Console JS:', ...info.consoleMessages.map((e) => `  - ${e}`));
  }
  return lines.join('\n');
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackQuality: () => string;
  getPlayerState?: () => number;
  getIframe?: () => HTMLIFrameElement | null;
  setPlaybackQuality: (suggestedQuality: string) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    config: {
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onPlaybackQualityChange?: (event: { data: string }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiLoadPromise: Promise<YTNamespace> | null = null;

function loadOfficialYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window indisponível.'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiLoadPromise) return ytApiLoadPromise;

  ytApiLoadPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingScript = document.getElementById('yt-official-iframe-api');
    const timeout = window.setTimeout(() => {
      ytApiLoadPromise = null;
      reject(new Error('Não foi possível carregar a API oficial do YouTube.'));
    }, 15_000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        ytApiLoadPromise = null;
        reject(new Error('API oficial do YouTube indisponível.'));
      }
    };

    if (!existingScript) {
      const script = document.createElement('script');
      script.id = 'yt-official-iframe-api';
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiLoadPromise = null;
        reject(new Error('Falha ao baixar a API oficial do YouTube.'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiLoadPromise;
}

interface YouTubeIncomingPromptProps {
  signal: YouTubeSignalDoc;
  onAccept: () => void;
  onReject: () => void;
}

export function YouTubeIncomingPrompt({
  signal,
  onAccept,
  onReject,
}: YouTubeIncomingPromptProps) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    signal.expiresAtMs ? Math.max(0, Math.ceil((signal.expiresAtMs - Date.now()) / 1000)) : 30,
  );

  useEffect(() => {
    const tick = () => {
      if (!signal.expiresAtMs) return;
      setSecondsLeft(Math.max(0, Math.ceil((signal.expiresAtMs - Date.now()) / 1000)));
    };
    tick();
    const t = window.setInterval(tick, 500);
    return () => window.clearInterval(t);
  }, [signal.expiresAtMs]);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      data-testid="youtube_incoming_auth_prompt"
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#141A26] border border-[#5C94FF]/55 p-6 text-center space-y-4 shadow-2xl">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center">
          <Youtube className="w-6 h-6 text-red-500" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold text-[#F2F4F8]">
            {signal.promptText || YOUTUBE_AUTH_PROMPT_TEXT}
          </h2>
          {signal.videoTitle ? (
            <p className="text-xs text-[#C5CDDC] break-words">{signal.videoTitle}</p>
          ) : null}
          <p className="text-xs text-[#8D98AD] font-mono tabular-nums">
            Expira em {secondsLeft}s
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            data-testid="youtube_auth_reject_btn"
            onClick={onReject}
            className="min-h-[48px] rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.12] text-sm font-medium text-[#E2E6EF] cursor-pointer"
          >
            Não
          </button>
          <button
            type="button"
            data-testid="youtube_auth_accept_btn"
            onClick={onAccept}
            className="min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
          >
            Sim
          </button>
        </div>
      </div>
    </div>
  );
}

interface YouTubePlayerViewProps {
  phase: YouTubeUiPhase;
  video: YouTubeSelectedVideo | null;
  isMinimized: boolean;
  isInPip?: boolean;
  authSecondsLeft: number;
  authExpiresAtMs?: number | null;
  suppressStatusModal?: boolean;
  errorMessage: string | null;
  connectionWarning: string | null;
  hReady: boolean;
  eReady: boolean;
  isPlaying: boolean;
  currentPositionSec: number;
  actualQuality: string;
  remoteCommand: YouTubeRemoteCommand | null;
  onToggleMinimize: () => void;
  onOpenBrowser?: () => void;
  onExpandFromBrowser?: () => void;
  onRetryAuth: () => void;
  onCancelPendingAuth?: () => void;
  onEndSession: () => void;
  onDismissOutcome: () => void;
  onPlayerReady: () => void;
  onLocalPlay: (posSec: number) => void;
  onLocalPause: (posSec: number) => void;
  onLocalSeek: (posSec: number) => void;
  onLocalVideoChanged?: (videoId: string, title?: string) => void;
  onLocalProgress: (posSec: number) => void;
  onLocalQuality: (quality: string) => void;
  onPlayerError: (code: string, message: string) => void;
}

export function YouTubePlayerView({
  phase,
  video,
  isMinimized,
  isInPip = false,
  authSecondsLeft: _authSecondsLeft,
  authExpiresAtMs = null,
  suppressStatusModal = false,
  errorMessage,
  connectionWarning,
  hReady: _hReady,
  eReady: _eReady,
  isPlaying,
  currentPositionSec,
  actualQuality: _actualQuality,
  remoteCommand,
  onToggleMinimize,
  onOpenBrowser,
  onExpandFromBrowser,
  onRetryAuth,
  onCancelPendingAuth,
  onEndSession,
  onDismissOutcome,
  onPlayerReady,
  onLocalPlay,
  onLocalPause,
  onLocalSeek,
  onLocalVideoChanged,
  onLocalProgress,
  onLocalQuality,
  onPlayerError,
}: YouTubePlayerViewProps) {
  const playerSlotWrapperRef = useRef<HTMLDivElement | null>(null);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerInstanceRef = useRef<YTPlayerInstance | null>(null);
  const suppressLocalUntilRef = useRef<number>(0);
  const lastAppliedCmdIdRef = useRef<number>(0);
  const nativePosRef = useRef<number>(0);
  const nativeMountedRef = useRef<boolean>(false);
  const [playerReadyLocal, setPlayerReadyLocal] = useState(false);
  const [isFullscreenLandscape, setIsFullscreenLandscape] = useState(false);
  const [miniplayerNotice, setMiniplayerNotice] = useState<string | null>(null);
  const [debugInfo, setDebugInfo] = useState<YouTubeEmbedDebugInfo | null>(null);
  const [showDiagPanel, setShowDiagPanel] = useState(false);
  const [diagCopied, setDiagCopied] = useState(false);
  const [miniBottomPx, setMiniBottomPx] = useState(16);
  const miniDragRef = useRef<{
    pointerId: number;
    startY: number;
    startBottomPx: number;
    moved: boolean;
  } | null>(null);
  const suppressMiniClickRef = useRef(false);
  const fullscreenHistoryPushedRef = useRef(false);
  const miniplayerNoticeTimerRef = useRef<number | null>(null);

  const useNativePlayer = isNativeAndroid();

  const onPlayerReadyRef = useRef(onPlayerReady);
  const onLocalPlayRef = useRef(onLocalPlay);
  const onLocalPauseRef = useRef(onLocalPause);
  const onLocalSeekRef = useRef(onLocalSeek);
  const onLocalVideoChangedRef = useRef(onLocalVideoChanged);
  const onLocalProgressRef = useRef(onLocalProgress);
  const onLocalQualityRef = useRef(onLocalQuality);
  const onPlayerErrorRef = useRef(onPlayerError);
  const onToggleMinimizeRef = useRef(onToggleMinimize);
  const onExpandFromBrowserRef = useRef(onExpandFromBrowser);
  const onEndSessionRef = useRef(onEndSession);
  const isMinimizedRef = useRef(isMinimized);
  const isFullscreenLandscapeRef = useRef(isFullscreenLandscape);
  const isInPipRef = useRef(isInPip);
  const isPlayingRef = useRef(isPlaying);
  const handleManualPlayPauseRef = useRef<() => void>(() => {});
  onPlayerReadyRef.current = onPlayerReady;
  onLocalPlayRef.current = onLocalPlay;
  onLocalPauseRef.current = onLocalPause;
  onLocalSeekRef.current = onLocalSeek;
  onLocalVideoChangedRef.current = onLocalVideoChanged;
  onLocalProgressRef.current = onLocalProgress;
  onLocalQualityRef.current = onLocalQuality;
  onPlayerErrorRef.current = onPlayerError;
  onToggleMinimizeRef.current = onToggleMinimize;
  onExpandFromBrowserRef.current = onExpandFromBrowser;
  onEndSessionRef.current = onEndSession;
  isMinimizedRef.current = isMinimized;
  isFullscreenLandscapeRef.current = isFullscreenLandscape;
  isInPipRef.current = isInPip;
  isPlayingRef.current = isPlaying;

  const shouldMountPlayer =
    Boolean(video) &&
    (phase === 'authorized' ||
      phase === 'preparing' ||
      phase === 'playing' ||
      phase === 'paused' ||
      phase === 'syncing' ||
      phase === 'minimized');

  const measureNativeHostLayout = () => {
    const hostEl = playerHostRef.current;
    const wrapperEl = playerSlotWrapperRef.current;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    if (isInPip) {
      return {
        left: 0,
        top: 0,
        width: viewportWidth,
        height: viewportHeight,
        viewportWidth,
        viewportHeight,
        visible: shouldMountPlayer && viewportWidth > 0 && viewportHeight > 0,
        cornerRadiusDp: 0,
        isMinimized: false,
        isFullscreen: false,
      };
    }
    if (useNativePlayer && isMinimized && !isInPip) {
      return {
        left: 0,
        top: 0,
        width: 10,
        height: 10,
        viewportWidth,
        viewportHeight,
        visible: shouldMountPlayer,
        cornerRadiusDp: 12,
        isMinimized: true,
        isFullscreen: false,
      };
    }
    if (!hostEl) {
      return {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        viewportWidth,
        viewportHeight,
        visible: false,
        cornerRadiusDp: isMinimized ? 12 : 16,
        isMinimized,
        isFullscreen: isFullscreenLandscape,
      };
    }
    const rect = hostEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let occluded = false;
    if (
      !isMinimized &&
      rect.width > 4 &&
      rect.height > 4 &&
      cx >= 0 &&
      cy >= 0 &&
      cx <= viewportWidth &&
      cy <= viewportHeight
    ) {
      const topEl = document.elementFromPoint(cx, cy);
      if (topEl) {
        const insideSlot =
          hostEl.contains(topEl) || Boolean(wrapperEl && wrapperEl.contains(topEl));
        if (!insideSlot) {
          occluded = true;
        }
      }
    }
    const visible =
      shouldMountPlayer &&
      rect.width > 4 &&
      rect.height > 4 &&
      viewportWidth > 0 &&
      viewportHeight > 0 &&
      !occluded;

    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      viewportWidth,
      viewportHeight,
      visible,
      cornerRadiusDp: isFullscreenLandscape ? 0 : isMinimized ? 12 : 16,
      isMinimized,
      isFullscreen: isFullscreenLandscape,
    };
  };

  // Gerencia orientação horizontal/fullscreen e retorno pelo botão Voltar do Android
  useEffect(() => {
    if (!isFullscreenLandscape) return;
    void setNativeYouTubeFullscreenLandscape(true);
    if (!fullscreenHistoryPushedRef.current) {
      try {
        window.history.pushState({ heYtFullscreen: true }, '');
        fullscreenHistoryPushedRef.current = true;
      } catch {
        // ignore history error
      }
    }
    const handlePopState = () => {
      fullscreenHistoryPushedRef.current = false;
      setIsFullscreenLandscape(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      void setNativeYouTubeFullscreenLandscape(false);
    };
  }, [isFullscreenLandscape]);

  // Sai do fullscreen automaticamente se a sessão encerrar, minimizar ou entrar em erro
  useEffect(() => {
    if (isFullscreenLandscape && (!shouldMountPlayer || isMinimized)) {
      fullscreenHistoryPushedRef.current = false;
      setIsFullscreenLandscape(false);
    }
  }, [isFullscreenLandscape, isMinimized, shouldMountPlayer]);

  useEffect(() => {
    return () => {
      if (miniplayerNoticeTimerRef.current !== null) {
        window.clearTimeout(miniplayerNoticeTimerRef.current);
      }
    };
  }, []);

  const handleToggleFullscreenLandscape = () => {
    if (isFullscreenLandscape) {
      if (fullscreenHistoryPushedRef.current) {
        fullscreenHistoryPushedRef.current = false;
        window.history.back();
      } else {
        setIsFullscreenLandscape(false);
      }
    } else {
      setIsFullscreenLandscape(true);
    }
  };

  const handleOpenHomeScreenMiniplayer = async () => {
    if (miniplayerNoticeTimerRef.current !== null) {
      window.clearTimeout(miniplayerNoticeTimerRef.current);
      miniplayerNoticeTimerRef.current = null;
    }
    setMiniplayerNotice(null);
    if (useNativePlayer) {
      const res = await enterNativeYouTubePictureInPicture();
      if (!res.entered && !res.isInPictureInPicture) {
        setMiniplayerNotice(
          res.supported
            ? 'Ative Picture-in-Picture para o app H nas configurações do Android para usar o miniplayer na tela inicial.'
            : 'Este aparelho não oferece suporte a Picture-in-Picture na tela inicial.',
        );
        miniplayerNoticeTimerRef.current = window.setTimeout(() => {
          setMiniplayerNotice(null);
          miniplayerNoticeTimerRef.current = null;
        }, 5000);
      }
      return;
    }
    setMiniplayerNotice(
      'Miniplayer na tela inicial disponível no app Android (Picture-in-Picture oficial).',
    );
    miniplayerNoticeTimerRef.current = window.setTimeout(() => {
      setMiniplayerNotice(null);
      miniplayerNoticeTimerRef.current = null;
    }, 5000);
  };

  // Inicializa o player oficial do YouTube SOMENTE após autorização de E
  useEffect(() => {
    if (!shouldMountPlayer || !video?.videoId || !playerHostRef.current) {
      return;
    }

    let cancelled = false;
    setPlayerReadyLocal(false);
    nativePosRef.current = 0;

    if (useNativePlayer) {
      nativeMountedRef.current = false;
      let listenerHandle: { remove: () => Promise<void> } | null = null;
      let resizeObserver: ResizeObserver | null = null;
      let syncIntervalId: number | null = null;

      const syncLayout = () => {
        if (cancelled || !nativeMountedRef.current) return;
        void updateNativeYouTubePlayerLayout(measureNativeHostLayout());
      };

      const startNativePlayer = async () => {
        listenerHandle = await addNativeYouTubePlayerEventListener((ev) => {
          if (cancelled) return;
          if (ev.event === 'ready') {
            onLocalQualityRef.current(ev.quality || YOUTUBE_PREFERRED_QUALITY);
            setPlayerReadyLocal(true);
            onPlayerReadyRef.current();
            syncLayout();
            return;
          }
          if (ev.event === 'quality') {
            if (ev.quality) onLocalQualityRef.current(ev.quality);
            return;
          }
          if (ev.event === 'seek') {
            const pos = Number(ev.positionSec ?? nativePosRef.current);
            if (Number.isFinite(pos)) {
              nativePosRef.current = pos;
              onLocalSeekRef.current(pos);
            }
            return;
          }
          if (ev.event === 'progress') {
            const pos = Number(ev.positionSec ?? 0);
            if (Number.isFinite(pos)) {
              nativePosRef.current = pos;
              onLocalProgressRef.current(pos);
            }
            return;
          }
          if (ev.event === 'play' || ev.event === 'pause') {
            const pos = Number(ev.positionSec ?? nativePosRef.current);
            if (Number.isFinite(pos)) {
              nativePosRef.current = pos;
            }
            if (Date.now() < suppressLocalUntilRef.current) {
              return;
            }
            if (ev.event === 'play') {
              onLocalPlayRef.current(Number.isFinite(pos) ? pos : 0);
            } else {
              onLocalPauseRef.current(Number.isFinite(pos) ? pos : 0);
            }
            return;
          }
          if (ev.event === 'fullscreen_exit') {
            fullscreenHistoryPushedRef.current = false;
            setIsFullscreenLandscape(false);
            return;
          }
          if (ev.event === 'back_minimize') {
            if (isFullscreenLandscapeRef.current) {
              fullscreenHistoryPushedRef.current = false;
              setIsFullscreenLandscape(false);
            } else if (!isMinimizedRef.current) {
              onToggleMinimizeRef.current();
            }
            return;
          }
          if (ev.event === 'video_changed') {
            if (ev.videoId && typeof ev.videoId === 'string') {
                onLocalVideoChangedRef.current?.(ev.videoId, ev.title);
            }
            return;
          }
          if (ev.event === 'expand_from_browser') {
            onExpandFromBrowserRef.current?.();
            return;
          }
          if (ev.event === 'end_session') {
            onEndSessionRef.current();
            return;
          }
          if (ev.event === 'ended') {
            return;
          }
          if (ev.event === 'diag') {
            return;
          }
          if (ev.event === 'error') {
            void getNativeYouTubeEmbedDebugInfo().then((info) => {
              if (info) setDebugInfo(info);
            });
            if (ev.code === -99) {
              onPlayerErrorRef.current(
                'api_load_failed',
                ev.message || 'Não foi possível carregar o player oficial do YouTube.',
              );
            } else {
              const info = mapYouTubeIFrameError(typeof ev.code === 'number' ? ev.code : -1);
              onPlayerErrorRef.current(info.code, info.message);
            }
          }
        });

        if (cancelled) {
          void listenerHandle?.remove();
          return;
        }

        const initialLayout = measureNativeHostLayout();
        const mountRes = await mountNativeYouTubePlayer({
          videoId: video.videoId,
          listId: video.listId ?? null,
          listIndex: typeof video.listIndex === 'number' ? video.listIndex : null,
          preferredQuality: YOUTUBE_PREFERRED_QUALITY,
          ...initialLayout,
        });

        if (cancelled) {
          void listenerHandle?.remove();
          void destroyNativeYouTubePlayer();
          return;
        }

        if (!mountRes.mounted) {
          onPlayerErrorRef.current(
            'api_load_failed',
            'Não foi possível iniciar o player oficial do YouTube no Android.',
          );
          return;
        }

        nativeMountedRef.current = true;
        syncLayout();
        if (typeof ResizeObserver !== 'undefined' && playerHostRef.current) {
          resizeObserver = new ResizeObserver(syncLayout);
          resizeObserver.observe(playerHostRef.current);
        }
        window.addEventListener('resize', syncLayout);
        window.addEventListener('scroll', syncLayout, true);
        syncIntervalId = window.setInterval(syncLayout, 350);
      };

      void startNativePlayer();

      return () => {
        cancelled = true;
        nativeMountedRef.current = false;
        if (syncIntervalId !== null) window.clearInterval(syncIntervalId);
        resizeObserver?.disconnect();
        window.removeEventListener('resize', syncLayout);
        window.removeEventListener('scroll', syncLayout, true);
        void listenerHandle?.remove();
        void destroyNativeYouTubePlayer();
      };
    }

    const mountContainer = document.createElement('div');
    mountContainer.style.width = '100%';
    mountContainer.style.height = '100%';
    playerHostRef.current.innerHTML = '';
    playerHostRef.current.appendChild(mountContainer);

    void loadOfficialYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const playerVars: Record<string, string | number> = {
          autoplay: 0,
          controls: 0,
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          disablekb: 1,
          fs: 0,
          enablejsapi: 1,
          origin: window.location.origin,
          widget_referrer: window.location.href,
        };
        if (video.listId) {
          playerVars.listType = 'playlist';
          playerVars.list = video.listId;
          if (typeof video.listIndex === 'number' && video.listIndex >= 1) {
            playerVars.index = video.listIndex - 1;
          }
        }
        let playlistPositioned = false;
        let cachedPlaylist: string[] = [];
        let lastTrackId = video.videoId;
        let lastAutoAdvanceMs = 0;
        let awaitingPlaylistTargetId = video.listId && video.videoId && !video.listIndex ? video.videoId : '';
        let awaitingDeadlineMs = awaitingPlaylistTargetId ? Date.now() + 4000 : 0;
        const clearExpiredAwait = () => {
          if (awaitingPlaylistTargetId && awaitingDeadlineMs > 0 && Date.now() > awaitingDeadlineMs) {
            awaitingPlaylistTargetId = '';
            awaitingDeadlineMs = 0;
          }
        };
        const refreshPlaylistCache = (target: YTPlayerInstance): string[] => {
          try {
            const plNow = (target as unknown as { getPlaylist?: () => string[] }).getPlaylist?.();
            if (Array.isArray(plNow) && plNow.length > 0) {
              cachedPlaylist = plNow.slice();
            }
          } catch {
            // ignore
          }
          return cachedPlaylist;
        };
        const playerConfig: {
          videoId?: string;
          playerVars: Record<string, string | number>;
          events: {
            onReady: (event: { target: YTPlayerInstance }) => void;
            onStateChange: (event: { target: YTPlayerInstance; data: number }) => void;
            onPlaybackQualityChange: (event: { data: string }) => void;
            onError: (event: { data: number }) => void;
          };
        } = {
          playerVars,
          events: {
            onReady: (event) => {
              if (cancelled) return;
              try {
                const iframeEl = event.target.getIframe?.();
                if (iframeEl) {
                  iframeEl.setAttribute('referrerpolicy', YOUTUBE_REFERRER_POLICY);
                  iframeEl.referrerPolicy = YOUTUBE_REFERRER_POLICY;
                  iframeEl.setAttribute('data-youtube-pip-disabled', 'true');
                }
                if (video.listId && video.videoId && !video.listIndex && !playlistPositioned) {
                  const rawTarget = event.target as unknown as {
                    cuePlaylist?: (cfg: { listType: string; list: string; index: number }) => void;
                    getVideoData?: () => { video_id?: string; title?: string };
                  };
                  const list = refreshPlaylistCache(event.target);
                  if (list.length > 0) {
                    const idx = list.indexOf(video.videoId);
                    playlistPositioned = true;
                    if (idx > 0 && rawTarget.cuePlaylist) {
                      suppressLocalUntilRef.current = Date.now() + 2500;
                      awaitingPlaylistTargetId = video.videoId;
                      awaitingDeadlineMs = Date.now() + 4000;
                      rawTarget.cuePlaylist({ listType: 'playlist', list: video.listId, index: idx });
                    } else {
                      awaitingPlaylistTargetId = '';
                      awaitingDeadlineMs = 0;
                      const actualId = idx === 0 ? list[0] : rawTarget.getVideoData?.()?.video_id;
                      if (actualId) {
                        lastTrackId = actualId;
                        onLocalVideoChangedRef.current?.(actualId, rawTarget.getVideoData?.()?.title);
                      }
                    }
                  }
                }
                event.target.setPlaybackQuality(YOUTUBE_PREFERRED_QUALITY);
              } catch {
                // O player oficial decide a qualidade final disponível
              }
              onLocalQualityRef.current(
                event.target.getPlaybackQuality?.() || YOUTUBE_PREFERRED_QUALITY,
              );
              setPlayerReadyLocal(true);
              onPlayerReadyRef.current();
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const q = event.target.getPlaybackQuality?.();
              if (q) onLocalQualityRef.current(q);

              const stateCode = event.data;
              const PLAYING = YT.PlayerState?.PLAYING ?? 1;
              const PAUSED = YT.PlayerState?.PAUSED ?? 2;
              const ENDED = YT.PlayerState?.ENDED ?? 0;
              const CUED = YT.PlayerState?.CUED ?? 5;
              const rawTarget = event.target as unknown as {
                getVideoData?: () => { video_id?: string; title?: string };
                getPlaylistIndex?: () => number;
                playVideoAt?: (index: number) => void;
                nextVideo?: () => void;
              };
              refreshPlaylistCache(event.target);
              if (stateCode === CUED && lastAutoAdvanceMs > 0 && Date.now() - lastAutoAdvanceMs < 3500) {
                try {
                  event.target.playVideo();
                } catch {
                  // ignore
                }
              }
              if (stateCode === ENDED) {
                if (video.listId && Date.now() - lastAutoAdvanceMs >= 800) {
                  try {
                    const plArr = refreshPlaylistCache(event.target);
                    let plIdx = typeof rawTarget.getPlaylistIndex === 'function' ? rawTarget.getPlaylistIndex() : -1;
                    if (plArr.length > 0 && (plIdx < 0 || plIdx >= plArr.length)) {
                      plIdx = plArr.indexOf(lastTrackId);
                    }
                    if (plArr.length > 0 && plIdx >= 0 && plIdx + 1 < plArr.length) {
                      const nextIdx = plIdx + 1;
                      const nextId = plArr[nextIdx];
                      lastAutoAdvanceMs = Date.now();
                      awaitingPlaylistTargetId = '';
                      awaitingDeadlineMs = 0;
                      lastTrackId = nextId;
                      if (typeof rawTarget.playVideoAt === 'function') {
                        rawTarget.playVideoAt(nextIdx);
                      } else {
                        rawTarget.nextVideo?.();
                      }
                      onLocalVideoChangedRef.current?.(nextId, undefined);
                    } else if (plArr.length === 0 || plIdx < 0) {
                      lastAutoAdvanceMs = Date.now();
                      awaitingPlaylistTargetId = '';
                      awaitingDeadlineMs = 0;
                      rawTarget.nextVideo?.();
                    }
                  } catch {
                    try {
                      rawTarget.nextVideo?.();
                    } catch {
                      // ignore
                    }
                  }
                }
                return;
              }
              if (Date.now() < suppressLocalUntilRef.current) {
                return;
              }
              const pos = Number(event.target.getCurrentTime?.() ?? 0);

              if (stateCode === PLAYING) {
                try {
                  clearExpiredAwait();
                  const vData = rawTarget.getVideoData?.();
                  if (vData?.video_id) {
                    if (awaitingPlaylistTargetId) {
                      if (vData.video_id === awaitingPlaylistTargetId) {
                        awaitingPlaylistTargetId = '';
                        awaitingDeadlineMs = 0;
                        lastTrackId = vData.video_id;
                        onLocalVideoChangedRef.current?.(vData.video_id, vData.title);
                      }
                    } else if (vData.video_id !== lastTrackId) {
                      lastTrackId = vData.video_id;
                      onLocalVideoChangedRef.current?.(vData.video_id, vData.title);
                    }
                  }
                } catch {
                  // ignore
                }
                onLocalPlayRef.current(pos);
              } else if (stateCode === PAUSED) {
                onLocalPauseRef.current(pos);
              }
            },
            onPlaybackQualityChange: (event) => {
              if (!cancelled && event.data) {
                onLocalQualityRef.current(event.data);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              const info = mapYouTubeIFrameError(event.data);
              onPlayerErrorRef.current(info.code, info.message);
            },
          },
        };
        if (!video.listId && video.videoId) {
          playerConfig.videoId = video.videoId;
        }
        const player = new YT.Player(mountContainer, playerConfig);
        playerInstanceRef.current = player;
      })
      .catch((err) => {
        if (!cancelled) {
          onPlayerErrorRef.current(
            'api_load_failed',
            err instanceof Error
              ? err.message
              : 'Não foi possível carregar o player oficial do YouTube.',
          );
        }
      });

    return () => {
      cancelled = true;
      try {
        playerInstanceRef.current?.destroy();
      } catch {
        // ignore cleanup error
      }
      playerInstanceRef.current = null;
      if (playerHostRef.current) {
        playerHostRef.current.innerHTML = '';
      }
    };
  }, [shouldMountPlayer, video?.videoId, video?.listId, video?.listIndex, useNativePlayer]);

  // Atualiza snapshot de diagnóstico quando a sessão entra em erro no Android
  useEffect(() => {
    if (!useNativePlayer) return;
    if (phase === 'idle' || phase === 'ended') {
      setDebugInfo(null);
      setShowDiagPanel(false);
      setDiagCopied(false);
      return;
    }
    if (phase !== 'error') return;
    let active = true;
    void getNativeYouTubeEmbedDebugInfo().then((info) => {
      if (active && info) {
        setDebugInfo((prev) => ({
          ...info,
          thirdPartyCookiesAccepted:
            info.thirdPartyCookiesAccepted || prev?.thirdPartyCookiesAccepted,
        }));
      }
    });
    return () => {
      active = false;
    };
  }, [phase, useNativePlayer]);

  // Atualiza posicionamento do WebView nativo ao minimizar/expandir/mudar fase
  useEffect(() => {
    if (!useNativePlayer || !shouldMountPlayer || !nativeMountedRef.current) return;
    const pushLayout = () => {
      void updateNativeYouTubePlayerLayout(measureNativeHostLayout());
    };
    const raf1 = window.requestAnimationFrame(pushLayout);
    const t1 = window.setTimeout(pushLayout, 60);
    const t2 = window.setTimeout(pushLayout, 180);
    const t3 = window.setTimeout(pushLayout, 360);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [useNativePlayer, shouldMountPlayer, isMinimized, isFullscreenLandscape, isInPip, phase, connectionWarning]);

  useEffect(() => {
    if (!useNativePlayer || !shouldMountPlayer || !nativeMountedRef.current || !isMinimized) return;
    const raf = window.requestAnimationFrame(() => {
      void updateNativeYouTubePlayerLayout(measureNativeHostLayout());
    });
    return () => window.cancelAnimationFrame(raf);
  }, [useNativePlayer, shouldMountPlayer, isMinimized, miniBottomPx]);

  // Atualiza tempo local continuamente sem disparar comandos de rede (fallback web)
  useEffect(() => {
    if (useNativePlayer || !playerReadyLocal || !shouldMountPlayer) return;
    const timer = window.setInterval(() => {
      const p = playerInstanceRef.current;
      if (!p) return;
      try {
        const t = Number(p.getCurrentTime?.() ?? 0);
        if (Number.isFinite(t)) onLocalProgressRef.current(t);
      } catch {
        // ignore read error
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [useNativePlayer, playerReadyLocal, shouldMountPlayer]);

  // Executa comandos recebidos do E com supressão de eco (sem loop nem PLAY em heartbeat)
  useEffect(() => {
    if (!remoteCommand || remoteCommand.id === lastAppliedCmdIdRef.current) return;
    lastAppliedCmdIdRef.current = remoteCommand.id;
    if (remoteCommand.kind === 'none') return;

    if (useNativePlayer) {
      const suppressMs = remoteCommand.kind === 'seek' ? 1200 : 900;
      suppressLocalUntilRef.current = Date.now() + suppressMs;
      void sendNativeYouTubePlayerCommand({
        kind: remoteCommand.kind,
        positionSec: remoteCommand.positionSec,
        suppressMs,
        driftThresholdSec: YOUTUBE_DRIFT_THRESHOLD_SEC,
      });
      return;
    }

    const p = playerInstanceRef.current;
    if (!p) return;

    suppressLocalUntilRef.current = Date.now() + 900;
    try {
      const playerState =
        typeof p.getPlayerState === 'function' ? p.getPlayerState() : undefined;
      if (remoteCommand.kind === 'stop') {
        if (playerState !== 2 && playerState !== 0) {
          p.pauseVideo();
        }
        return;
      }

      const localPos = Number(p.getCurrentTime?.() ?? 0);
      const drifted = shouldSeekForDrift(
        localPos,
        remoteCommand.positionSec,
        YOUTUBE_DRIFT_THRESHOLD_SEC,
      );

      if (remoteCommand.kind === 'seek') {
        if (drifted) {
          p.seekTo(remoteCommand.positionSec, true);
        }
        return;
      }

      if (drifted) {
        p.seekTo(remoteCommand.positionSec, true);
      }

      if (remoteCommand.kind === 'play') {
        // Não chama playVideo() novamente se já estiver reproduzindo (evita engolir/piscar playback)
        if (playerState !== 1) {
          p.setPlaybackQuality(YOUTUBE_PREFERRED_QUALITY);
          p.playVideo();
        }
      } else if (remoteCommand.kind === 'pause') {
        if (playerState !== 2) {
          p.pauseVideo();
        }
      }
    } catch {
      // ignore player command error if destroyed
    }
  }, [remoteCommand, useNativePlayer]);

  const handleManualPlayPause = () => {
    if (useNativePlayer) {
      const pos = Number.isFinite(nativePosRef.current) ? nativePosRef.current : currentPositionSec;
      suppressLocalUntilRef.current = Date.now() + 600;
      if (isPlaying) {
        void sendNativeYouTubePlayerCommand({ kind: 'pause', positionSec: pos, suppressMs: 600 });
        onLocalPause(pos);
      } else {
        void sendNativeYouTubePlayerCommand({ kind: 'play', positionSec: pos, suppressMs: 600 });
        onLocalPlay(pos);
      }
      return;
    }

    const p = playerInstanceRef.current;
    if (!p) return;
    try {
      const pos = Number(p.getCurrentTime?.() ?? currentPositionSec);
      if (isPlaying) {
        p.pauseVideo();
        onLocalPause(pos);
      } else {
        p.setPlaybackQuality(YOUTUBE_PREFERRED_QUALITY);
        p.playVideo();
        onLocalPlay(pos);
      }
    } catch {
      // ignore
    }
  };

  handleManualPlayPauseRef.current = handleManualPlayPause;

  // Pausa imediatamente áudio e vídeo ao sair do aplicativo sem PiP
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void addNativePauseListener((inPip) => {
      if (!inPip && !isInPipRef.current && isPlayingRef.current) {
        handleManualPlayPauseRef.current();
      }
    }).then((handle) => {
      if (!handle) return;
      if (cancelled) {
        void handle.remove();
        return;
      }
      unlisten = () => {
        void handle.remove();
      };
    });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, []);

  if (phase === 'idle' || phase === 'ended') {
    return null;
  }

  // Ao encerrar (X ou Encerrar), não exibe nenhum pop-up
  if (phase === 'ending') {
    return null;
  }

  // Nunca exibir pop-up/mensagem para erro ou tempo esgotado (Erros 1 e 7)
  if (phase === 'expired' || phase === 'error') {
    return null;
  }

  // Estados de pré-reprodução: aguardando confirmação ou recusado
  if (phase === 'waiting_auth' || phase === 'rejected') {
    if (suppressStatusModal) {
      return null;
    }

    const isWaitingAuth = phase === 'waiting_auth';
    const isRetryable = phase === 'rejected';
    const handleCancelOrBack = () => {
      if (isWaitingAuth) {
        if (onCancelPendingAuth) {
          onCancelPendingAuth();
        } else {
          onEndSession();
        }
      } else {
        onDismissOutcome();
      }
    };
    const remainingMs =
      typeof authExpiresAtMs === 'number'
        ? Math.max(0, authExpiresAtMs - Date.now())
        : YOUTUBE_AUTH_TIMEOUT_MS;
    const startScale = Math.max(
      0,
      Math.min(1, remainingMs / YOUTUBE_AUTH_TIMEOUT_MS),
    );
    const barAnimKey = authExpiresAtMs ?? 'default';

    // Erros técnicos/tempo esgotado nunca exibem modal (Erros 1 e 7)
    const showErrorDetails = false;

    return (
      <div
        role="dialog"
        aria-modal="true"
        data-testid="youtube_status_modal"
        className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-5"
      >
        <div className="relative w-full max-w-sm rounded-3xl bg-[#11141B] border border-white/[0.1] px-6 pt-12 pb-6 text-center shadow-2xl flex flex-col gap-5">
          <button
            type="button"
            data-testid="youtube_popup_back_button"
            onClick={handleCancelOrBack}
            aria-label="Voltar"
            title="Voltar"
            className="absolute top-2.5 left-2.5 min-h-[48px] min-w-[48px] bg-transparent border-0 text-[#5C94FF] hover:opacity-80 inline-flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="flex flex-col items-center justify-center gap-2">
            <h2
              data-testid="youtube_waiting_message"
              className="text-base font-semibold text-[#5C94FF] leading-snug"
            >
              {phase === 'rejected'
                ? 'Solicitação recusada'
                : 'Aguardando Confirmação'}
            </h2>

            {showErrorDetails && errorMessage ? (
              <p className="text-xs text-[#C5CDDC] leading-relaxed [overflow-wrap:anywhere]">
                {errorMessage}
              </p>
            ) : null}
          </div>

          {false && useNativePlayer && debugInfo ? (
            <div className="text-left space-y-2">
              <button
                type="button"
                data-testid="youtube_diag_toggle"
                onClick={() => setShowDiagPanel((prev) => !prev)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#C5CDDC] flex items-center justify-between gap-2 cursor-pointer"
              >
                <span>{showDiagPanel ? 'Ocultar diagnóstico técnico' : 'Ver diagnóstico técnico'}</span>
                {showDiagPanel ? (
                  <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
              </button>
              {showDiagPanel ? (
                <div className="rounded-xl bg-[#0A0C10] border border-white/[0.1] p-3 space-y-2.5">
                  <pre
                    data-testid="youtube_diag_report"
                    className="max-h-48 overflow-auto no-scrollbar text-[10px] leading-relaxed font-mono text-[#C5CDDC] whitespace-pre-wrap break-all select-text"
                  >
                    {formatYouTubeEmbedDebugReport(debugInfo)}
                  </pre>
                  <button
                    type="button"
                    data-testid="youtube_diag_copy"
                    onClick={() => {
                      const text = formatYouTubeEmbedDebugReport(debugInfo);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(text).then(() => {
                          setDiagCopied(true);
                          window.setTimeout(() => setDiagCopied(false), 2000);
                        });
                      }
                    }}
                    className="w-full min-h-[48px] px-3 rounded-lg bg-[#1C2333] hover:bg-[#232C40] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {diagCopied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        <span>Diagnóstico copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" aria-hidden="true" />
                        <span>Copiar diagnóstico</span>
                      </>
                    )}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-2.5">
            {/* Espaço de altura fixa: impede o pop-up e o fundo de mudarem de tamanho quando o botão "Tente novamente" substitui a barra azul */}
            <div className="w-full h-12 flex items-center justify-center shrink-0">
              {isWaitingAuth ? (
                <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    key={barAnimKey}
                    className="h-full w-full bg-[#5C94FF] he-yt-progress-bar-continuous"
                    style={{
                      ['--he-yt-start-scale' as string]: String(startScale),
                      animationDuration: `${remainingMs}ms`,
                    }}
                  />
                </div>
              ) : isRetryable ? (
                <button
                  type="button"
                  data-testid="youtube_retry_auth_button"
                  onClick={onRetryAuth}
                  className="w-full h-12 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                  <span>Tente novamente</span>
                </button>
              ) : null}
            </div>

            <button
              type="button"
              data-testid="youtube_cancel_auth_button"
              onClick={handleCancelOrBack}
              className="w-full h-12 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] cursor-pointer"
            >
              Cancelar solicitação
            </button>
          </div>
        </div>
      </div>
    );
  }

  // No Android nativo, o visor minimizado usa o mesmo overlay nativo do navegador YouTube (sem tela preta),
  // mantendo playerHostRef montado para não perder/derrubar a instância durante trocas de faixa ou minimização.
  if (useNativePlayer && isMinimized && !isInPip) {
    return (
      <div
        data-testid="youtube_player_minimized"
        className="fixed bottom-0 left-0 w-0 h-0 overflow-hidden opacity-0 pointer-events-none"
        aria-hidden="true"
      >
        <div ref={playerSlotWrapperRef} className="w-0 h-0 overflow-hidden">
          <div ref={playerHostRef} className="w-0 h-0" />
        </div>
      </div>
    );
  }

  // Player oficial do YouTube (casinha minimiza dentro do H; botão Miniplayer ativa PiP oficial na tela inicial)
  return (
    <div
      data-testid={
        isFullscreenLandscape
          ? 'youtube_player_fullscreen'
          : isMinimized
            ? 'youtube_player_minimized'
            : 'youtube_player_expanded'
      }
      data-pip-root={isInPip ? 'true' : undefined}
      className={
        isInPip
          ? 'fixed inset-0 z-[80] bg-black flex items-center justify-center overflow-hidden'
          : isFullscreenLandscape
            ? 'fixed inset-0 z-[70] bg-black flex items-center justify-center overflow-hidden'
            : isMinimized
              ? 'fixed inset-x-4 z-[64] h-[76px] max-w-md mx-auto rounded-2xl bg-[#11141B] border border-white/[0.14] shadow-2xl overflow-hidden select-none p-1'
              : 'fixed inset-0 z-[64] bg-[#0A0C10] flex flex-col'
      }
      style={
        isMinimized
          ? {
              bottom: `calc(${miniBottomPx}px + env(safe-area-inset-bottom))`,
              transform: 'translateX(10px)',
              touchAction: 'none',
            }
          : !isFullscreenLandscape && !isInPip
            ? {
                paddingTop: 'max(1rem, env(safe-area-inset-top))',
                paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
              }
            : undefined
      }
      onClickCapture={(e) => {
        if (suppressMiniClickRef.current) {
          suppressMiniClickRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onPointerDown={(e) => {
        if (!isMinimized) return;
        suppressMiniClickRef.current = false;
        miniDragRef.current = {
          pointerId: e.pointerId,
          startY: e.clientY,
          startBottomPx: miniBottomPx,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        if (!isMinimized || !miniDragRef.current || miniDragRef.current.pointerId !== e.pointerId) {
          return;
        }
        const deltaY = miniDragRef.current.startY - e.clientY;
        if (!miniDragRef.current.moved) {
          if (Math.abs(deltaY) <= 8) return;
          miniDragRef.current.moved = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore if capture is unavailable
          }
        }
        const maxBottom = Math.max(16, window.innerHeight - 136);
        const nextBottom = Math.max(16, Math.min(maxBottom, miniDragRef.current.startBottomPx + deltaY));
        setMiniBottomPx(nextBottom);
      }}
      onPointerUp={(e) => {
        if (miniDragRef.current?.pointerId === e.pointerId) {
          if (miniDragRef.current.moved) {
            suppressMiniClickRef.current = true;
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }
          miniDragRef.current = null;
        }
      }}
      onPointerCancel={(e) => {
        if (miniDragRef.current?.pointerId === e.pointerId) {
          miniDragRef.current = null;
        }
      }}
    >
      {/* Cabeçalho expandido: linha divisória entre a casinha (em cima) e o YouTube vermelho (em baixo), com mesma distância */}
      {!isMinimized && !isFullscreenLandscape && !isInPip ? (
        <>
          <header
            data-pip-hide="true"
            className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0"
          >
            <button
              type="button"
              data-testid="youtube_minimize_button"
              onClick={onToggleMinimize}
              aria-label="Voltar ao início mantendo o vídeo minimizado no H"
              title="Início"
              className="min-h-[48px] min-w-[48px] bg-transparent hover:opacity-80 inline-flex items-center justify-center cursor-pointer"
            >
              <Home className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="youtube_end_button"
              onClick={onEndSession}
              aria-label="Encerrar reprodução nos dois dispositivos"
              className="min-h-[48px] px-2 bg-transparent hover:opacity-80 text-sm font-semibold text-rose-500 inline-flex items-center justify-center cursor-pointer"
            >
              Encerrar
            </button>
          </header>
          {onOpenBrowser ? (
            <div data-pip-hide="true" className="px-4 pt-3 shrink-0 flex items-center justify-start">
              <button
                type="button"
                data-testid="youtube_browse_button"
                onClick={onOpenBrowser}
                aria-label="Abrir YouTube mantendo o vídeo no visor"
                title="Abrir YouTube"
                className="min-h-[48px] min-w-[48px] bg-transparent hover:opacity-80 inline-flex items-center justify-center cursor-pointer"
              >
                <Youtube className="w-5 h-5 text-[#FF0000]" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Conteúdo principal: quando minimizado, o player segue montado (áudio/vídeo contínuos) */}
      <div
        className={
          isInPip || isFullscreenLandscape
            ? 'w-full h-full relative bg-black'
            : isMinimized
              ? 'h-full'
              : 'flex-1 flex flex-col justify-center px-4 py-4 gap-4 overflow-y-auto no-scrollbar'
        }
      >
        <div
          className={
            isInPip || isFullscreenLandscape
              ? 'w-full h-full relative'
              : isMinimized
                ? 'h-full flex items-stretch'
                : 'w-full flex flex-col gap-4'
          }
        >
          <div
            className={
              isInPip || isFullscreenLandscape
                ? 'w-full h-full relative'
                : isMinimized
                  ? 'h-full aspect-video shrink-0 relative'
                  : 'w-full max-w-3xl mx-auto relative'
            }
          >
            {!isInPip && !isFullscreenLandscape && !isMinimized && video?.listId ? (
              <div
                data-pip-hide="true"
                className="absolute bottom-full left-0 pb-2 pointer-events-none z-10 flex items-center justify-start"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  Playlist
                </span>
              </div>
            ) : null}
            <div
              ref={playerSlotWrapperRef}
              data-pip-video={isInPip ? 'true' : undefined}
              className={
                isInPip || isFullscreenLandscape
                  ? 'w-full h-full bg-black relative'
                  : isMinimized
                    ? 'w-full h-full rounded-xl overflow-hidden bg-black relative pointer-events-none select-none'
                    : 'w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/[0.1] relative'
              }
            >
              <div ref={playerHostRef} className="w-full h-full" />
              {!isMinimized && !playerReadyLocal && video ? (
                <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-2 pointer-events-none">
                  <Loader2 className="w-6 h-6 animate-spin text-[#5C94FF] relative z-10" />
                </div>
              ) : null}
            </div>
          </div>

          {isInPip ? null : isFullscreenLandscape ? (
            <>
              <button
                type="button"
                data-testid="youtube_fullscreen_exit_button"
                onClick={handleToggleFullscreenLandscape}
                aria-label="Voltar à tela normal"
                title="Voltar à tela normal"
                className="fixed top-9 left-4 z-[75] min-h-[48px] min-w-[48px] bg-transparent hover:opacity-80 text-white/95 hover:text-white flex items-center gap-1.5 justify-center cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
              >
                <ArrowLeft className="w-6 h-6" aria-hidden="true" />
                <Minimize2 className="w-5 h-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="youtube_fullscreen_pause_button"
                onClick={handleManualPlayPause}
                aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
                className="fixed bottom-4 right-4 z-[75] min-h-[48px] min-w-[48px] bg-transparent text-white/95 hover:text-white flex items-center justify-center cursor-pointer drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
              >
                {isPlaying ? (
                  <Pause className="w-7 h-7" aria-hidden="true" />
                ) : (
                  <Play className="w-7 h-7" aria-hidden="true" />
                )}
              </button>
            </>
          ) : isMinimized ? (
            <div className="flex-1 flex items-center justify-center px-2">
              <div className="flex items-center justify-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={handleManualPlayPause}
                  aria-label={isPlaying ? 'Pausar vídeo' : 'Reproduzir vídeo'}
                  className="min-h-[48px] min-w-[48px] rounded-xl bg-[#171B24] border border-white/[0.1] flex items-center justify-center cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 text-[#F2F4F8]" />
                  ) : (
                    <Play className="w-5 h-5 text-[#F2F4F8]" />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="youtube_expand_button"
                  onClick={onToggleMinimize}
                  aria-label="Expandir player"
                  className="min-h-[48px] min-w-[48px] rounded-xl bg-[#171B24] border border-white/[0.1] flex items-center justify-center cursor-pointer"
                >
                  <Maximize2 className="w-5 h-5 text-[var(--color-accent)]" />
                </button>
                <button
                  type="button"
                  onClick={onEndSession}
                  aria-label="Encerrar sessão"
                  className="min-h-[48px] min-w-[48px] rounded-xl bg-rose-500/90 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5 text-white" />
                </button>
              </div>
            </div>
          ) : (
            <div data-pip-hide="true" className="w-full max-w-3xl mx-auto space-y-3">
              {/* Avisos de erro/tempo esgotado suprimidos durante a reprodução (Erros 1 e 7) */}


              {/* Controles abaixo do vídeo: Expandir (horizontal) e Miniplayer na tela inicial (PiP oficial) */}
              <div className="flex items-center justify-center gap-4 pt-1">
                <button
                  type="button"
                  data-testid="youtube_fullscreen_expand_button"
                  onClick={handleToggleFullscreenLandscape}
                  aria-label="Expandir vídeo na horizontal"
                  title="Expandir na horizontal"
                  className="min-h-[48px] min-w-[48px] rounded-xl bg-[#141821] hover:bg-[#1A202C] border border-white/[0.1] inline-flex items-center justify-center cursor-pointer"
                >
                  <Maximize2 className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="youtube_floating_miniplayer_button"
                  onClick={() => void handleOpenHomeScreenMiniplayer()}
                  aria-label="Colocar vídeo na tela inicial do celular"
                  title="Miniplayer na tela inicial"
                  className="min-h-[48px] min-w-[48px] rounded-xl bg-[#141821] hover:bg-[#1A202C] border border-white/[0.1] inline-flex items-center justify-center cursor-pointer"
                >
                  <PictureInPicture2 className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
              </div>

              {miniplayerNotice ? (
                <p
                  data-testid="youtube_miniplayer_notice"
                  className="text-center text-[11px] leading-relaxed text-amber-200/90 px-2"
                >
                  {miniplayerNotice}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
