import { useEffect, useRef } from 'react';
import {
  addNativeYouTubeAuthOverlayActionListener,
  addNativeYouTubeClosedListener,
  addNativeYouTubeVideoListener,
  closeNativeYouTubeBrowser,
  isNativeAndroid,
  openNativeYouTubeBrowser,
  updateNativeYouTubeAuthOverlay,
} from '../lib/heNativeBridge';
import {
  YOUTUBE_AUTH_TIMEOUT_MS,
  YOUTUBE_OFFICIAL_HOME_URL,
  buildSelectedVideoFromUrlOrId,
  isYouTubeShortsUrl,
  type YouTubeSelectedVideo,
  type YouTubeUiPhase,
} from '../lib/youtubeHelpers';

interface YouTubeBrowserViewProps {
  isPaired: boolean;
  phase: YouTubeUiPhase;
  authExpiresAtMs: number | null;
  onSelectVideo: (video: YouTubeSelectedVideo) => void;
  onCancelPendingAuth: () => void;
  onRetryAuth: () => void;
  onDismissOutcome: () => void;
  onClose: () => void;
}

/**
 * Controlador invisível do navegador oficial do YouTube.
 * No APK Android, abre diretamente a WebView nativa em tela cheia e mantém
 * o YouTube aberto atrás do pop-up nativo de confirmação ao clicar em um vídeo.
 */
export function YouTubeBrowserView({
  phase,
  authExpiresAtMs,
  onSelectVideo,
  onCancelPendingAuth,
  onRetryAuth,
  onDismissOutcome,
  onClose,
}: YouTubeBrowserViewProps) {
  const nativeAndroid = isNativeAndroid();
  const openedRef = useRef(false);
  const phaseRef = useRef<YouTubeUiPhase>(phase);
  const onSelectVideoRef = useRef(onSelectVideo);
  const onCancelPendingAuthRef = useRef(onCancelPendingAuth);
  const onRetryAuthRef = useRef(onRetryAuth);
  const onDismissOutcomeRef = useRef(onDismissOutcome);
  const onCloseRef = useRef(onClose);

  phaseRef.current = phase;
  onSelectVideoRef.current = onSelectVideo;
  onCancelPendingAuthRef.current = onCancelPendingAuth;
  onRetryAuthRef.current = onRetryAuth;
  onDismissOutcomeRef.current = onDismissOutcome;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!nativeAndroid) {
      window.open(YOUTUBE_OFFICIAL_HOME_URL, '_blank', 'noopener,noreferrer');
      onCloseRef.current();
      return;
    }

    let active = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    const setup = async () => {
      const hVideo = await addNativeYouTubeVideoListener((payload) => {
        if (!active) return;
        const candidateUrl = payload.videoUrl || payload.videoId;
        if (isYouTubeShortsUrl(candidateUrl)) {
          return;
        }
        const selected = buildSelectedVideoFromUrlOrId(
          candidateUrl,
          payload.title ?? null,
          payload.listId ?? null,
          typeof payload.listIndex === 'number' ? payload.listIndex : null,
        );
        if (selected) {
          onSelectVideoRef.current(selected);
        }
      });
      if (hVideo) handles.push(hVideo);

      const hOverlay = await addNativeYouTubeAuthOverlayActionListener((action) => {
        if (!active) return;
        if (action === 'retry') {
          onRetryAuthRef.current();
          return;
        }
        if (action === 'cancel' || action === 'back') {
          if (phaseRef.current === 'waiting_auth') {
            onCancelPendingAuthRef.current();
          } else {
            onDismissOutcomeRef.current();
          }
        }
      });
      if (hOverlay) handles.push(hOverlay);

      const hClosed = await addNativeYouTubeClosedListener((payload) => {
        if (!active) return;
        if (payload.reason !== 'reopen' && payload.reason !== 'programmatic') {
          onCloseRef.current();
        }
      });
      if (hClosed) handles.push(hClosed);

      const opened = await openNativeYouTubeBrowser(YOUTUBE_OFFICIAL_HOME_URL);
      openedRef.current = opened;
      if (active && !opened) {
        onCloseRef.current();
      }
    };

    void setup();

    return () => {
      active = false;
      openedRef.current = false;
      handles.forEach((h) => void h.remove());
      void closeNativeYouTubeBrowser();
    };
  }, [nativeAndroid]);

  // Mantém o pop-up nativo sobre o navegador do YouTube em sincronia com o estado real
  useEffect(() => {
    if (!nativeAndroid) return;
    if (phase === 'waiting_auth') {
      const remainingMs =
        typeof authExpiresAtMs === 'number'
          ? Math.max(0, authExpiresAtMs - Date.now())
          : YOUTUBE_AUTH_TIMEOUT_MS;
      void updateNativeYouTubeAuthOverlay({
        state: 'waiting_auth',
        remainingMs,
        totalMs: YOUTUBE_AUTH_TIMEOUT_MS,
      });
    } else if (phase === 'rejected') {
      void updateNativeYouTubeAuthOverlay({ state: 'rejected' });
    } else if (phase === 'expired' || phase === 'error') {
      void updateNativeYouTubeAuthOverlay({ state: 'hidden' });
    } else if (phase === 'idle' || phase === 'ending' || phase === 'ended') {
      void updateNativeYouTubeAuthOverlay({ state: 'hidden' });
    }
  }, [authExpiresAtMs, nativeAndroid, phase]);

  return null;
}
