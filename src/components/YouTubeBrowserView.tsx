import { useEffect } from 'react';
import {
  addNativeYouTubeClosedListener,
  addNativeYouTubeVideoListener,
  closeNativeYouTubeBrowser,
  isNativeAndroid,
  openNativeYouTubeBrowser,
} from '../lib/heNativeBridge';
import {
  YOUTUBE_OFFICIAL_HOME_URL,
  buildSelectedVideoFromUrlOrId,
  isYouTubeShortsUrl,
  type YouTubeSelectedVideo,
} from '../lib/youtubeHelpers';

interface YouTubeBrowserViewProps {
  isPaired: boolean;
  onSelectVideo: (video: YouTubeSelectedVideo) => void;
  onClose: () => void;
}

/**
 * Controlador invisível do navegador oficial do YouTube.
 * No APK Android, abre diretamente a WebView nativa em tela cheia sem exibir
 * nenhuma tela intermediária por trás ao abrir ou fechar.
 */
export function YouTubeBrowserView({
  onSelectVideo,
  onClose,
}: YouTubeBrowserViewProps) {
  const nativeAndroid = isNativeAndroid();

  useEffect(() => {
    if (!nativeAndroid) {
      window.open(YOUTUBE_OFFICIAL_HOME_URL, '_blank', 'noopener,noreferrer');
      onClose();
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
        );
        if (selected) {
          onSelectVideo(selected);
        }
      });
      if (hVideo) handles.push(hVideo);

      const hClosed = await addNativeYouTubeClosedListener((payload) => {
        if (!active) return;
        if (payload.reason === 'user_back' || payload.reason === 'error') {
          onClose();
        }
      });
      if (hClosed) handles.push(hClosed);

      const opened = await openNativeYouTubeBrowser(YOUTUBE_OFFICIAL_HOME_URL);
      if (active && !opened) {
        onClose();
      }
    };

    void setup();

    return () => {
      active = false;
      handles.forEach((h) => void h.remove());
      void closeNativeYouTubeBrowser();
    };
  }, [nativeAndroid, onClose, onSelectVideo]);

  return null;
}
