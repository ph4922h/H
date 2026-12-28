import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Play,
  Search,
  ShieldAlert,
  Youtube,
} from 'lucide-react';
import {
  addNativeYouTubeAuthListener,
  addNativeYouTubeClosedListener,
  addNativeYouTubeVideoListener,
  closeNativeYouTubeBrowser,
  isNativeAndroid,
  openExternalBrowserUrl,
  openNativeYouTubeBrowser,
  openOfficialYouTubeApp,
  openYouTubeCustomTab,
} from '../lib/heNativeBridge';
import {
  YOUTUBE_OFFICIAL_HOME_URL,
  buildSelectedVideoFromUrlOrId,
  buildYouTubeThumbnailUrl,
  type YouTubeSelectedVideo,
} from '../lib/youtubeHelpers';

interface YouTubeBrowserViewProps {
  isPaired: boolean;
  onSelectVideo: (video: YouTubeSelectedVideo) => void;
  onClose: () => void;
}

export function YouTubeBrowserView({
  isPaired,
  onSelectVideo,
  onClose,
}: YouTubeBrowserViewProps) {
  const nativeAndroid = isNativeAndroid();
  const [urlInput, setUrlInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<YouTubeSelectedVideo | null>(null);
  const [nativeNote, setNativeNote] = useState<string | null>(null);
  const [nativeOpen, setNativeOpen] = useState(false);

  // No Android APK nativo, abre a WebView oficial fullscreen de https://www.youtube.com/
  useEffect(() => {
    if (!nativeAndroid) return;

    let active = true;
    const handles: Array<{ remove: () => Promise<void> }> = [];

    const setup = async () => {
      const hVideo = await addNativeYouTubeVideoListener((payload) => {
        if (!active) return;
        const selected = buildSelectedVideoFromUrlOrId(
          payload.videoUrl || payload.videoId,
          payload.title ?? null,
        );
        if (selected) {
          setNativeOpen(false);
          onSelectVideo(selected);
        }
      });
      if (hVideo) handles.push(hVideo);

      const hClosed = await addNativeYouTubeClosedListener((payload) => {
        if (!active) return;
        setNativeOpen(false);
        if (payload.reason === 'user_back') {
          onClose();
        }
      });
      if (hClosed) handles.push(hClosed);

      const hAuth = await addNativeYouTubeAuthListener(() => {
        if (!active) return;
        setNativeNote(
          'Por política OAuth do Google, o login web abre em aba integrada (Chrome Custom Tabs) dentro do H. Você também pode escolher vídeos direto no app oficial do YouTube (já logado) e usar Compartilhar → H & E.',
        );
      });
      if (hAuth) handles.push(hAuth);

      const opened = await openNativeYouTubeBrowser(YOUTUBE_OFFICIAL_HOME_URL);
      if (active) {
        setNativeOpen(opened);
        if (!opened) {
          setNativeNote(
            'Não foi possível abrir a WebView nativa agora. Use a aba integrada, compartilhe do app YouTube ou cole o link abaixo.',
          );
        }
      }
    };

    void setup();

    return () => {
      active = false;
      handles.forEach((h) => void h.remove());
      void closeNativeYouTubeBrowser();
    };
  }, [nativeAndroid, onClose, onSelectVideo]);

  const handleOpenExternalYouTube = () => {
    if (nativeAndroid) {
      void openYouTubeCustomTab(YOUTUBE_OFFICIAL_HOME_URL);
    } else {
      window.open(YOUTUBE_OFFICIAL_HOME_URL, '_blank', 'noopener,noreferrer');
    }
  };

  const handleOpenOfficialYouTubeApp = async () => {
    if (!nativeAndroid) {
      window.open(YOUTUBE_OFFICIAL_HOME_URL, '_blank', 'noopener,noreferrer');
      return;
    }
    const opened = await openOfficialYouTubeApp();
    if (opened) {
      setNativeNote(
        'No app oficial do YouTube (com sua conta já logada), toque em Compartilhar → H & E para trazer o vídeo direto para cá.',
      );
    } else {
      await openYouTubeCustomTab(YOUTUBE_OFFICIAL_HOME_URL);
    }
  };

  const handleReopenNativeWebView = async () => {
    setNativeNote(null);
    const opened = await openNativeYouTubeBrowser(YOUTUBE_OFFICIAL_HOME_URL);
    setNativeOpen(opened);
    if (!opened) {
      setNativeNote(
        'WebView indisponível neste dispositivo. Use o botão para abrir o YouTube no navegador oficial.',
      );
    }
  };

  const handleParseSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = buildSelectedVideoFromUrlOrId(urlInput);
    if (!parsed) {
      setPreviewVideo(null);
      setInputError(
        'Cole um link oficial do YouTube (ex.: youtube.com/watch?v=... ou youtu.be/...) ou o ID de 11 caracteres.',
      );
      return;
    }
    setInputError(null);
    setPreviewVideo(parsed);
  };

  const handleSendSelected = () => {
    if (!previewVideo) return;
    onSelectVideo(previewVideo);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Central do YouTube"
      data-testid="youtube_browser_view"
      className="fixed inset-0 z-[55] bg-[#0A0C10] text-[#F2F4F8] flex flex-col"
      style={{
        paddingTop: 'max(1rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
    >
      <header className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          data-testid="youtube_browser_back"
          onClick={onClose}
          aria-label="Voltar ao H"
          className="min-h-[48px] min-w-[48px] rounded-xl bg-[#141821] hover:bg-[#1A202C] border border-white/[0.08] flex items-center justify-center cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 min-w-0 flex-1 justify-center">
          <Youtube className="w-5 h-5 text-red-500 shrink-0" aria-hidden="true" />
          <h1 className="text-sm font-semibold truncate">YouTube</h1>
        </div>

        <button
          type="button"
          onClick={handleOpenExternalYouTube}
          aria-label="Abrir YouTube no navegador oficial"
          title="Abrir no navegador"
          className="min-h-[48px] min-w-[48px] rounded-xl bg-[#141821] hover:bg-[#1A202C] border border-white/[0.08] flex items-center justify-center cursor-pointer"
        >
          <ExternalLink className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-5 py-6">
        <div className="w-full max-w-md mx-auto space-y-5">
          {nativeAndroid && nativeOpen ? (
            <div className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 text-center space-y-2">
              <p className="text-sm font-medium text-[#F2F4F8]">
                Navegador oficial do YouTube aberto em tela cheia.
              </p>
              <p className="text-xs text-[#8D98AD]">
                Toque em qualquer vídeo para pedir autorização ao dispositivo E.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0">
                  <Youtube className="w-5 h-5 text-red-500" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-[#F2F4F8]">
                    Abrir site oficial do YouTube
                  </h2>
                  <p className="text-xs text-[#9AA5B8] leading-relaxed">
                    {nativeAndroid
                      ? 'Navegue, pesquise e selecione vídeos na WebView oficial. Ao escolher um vídeo, o H pede autorização ao E antes de reproduzir.'
                      : 'Por restrição de segurança do próprio YouTube (X-Frame-Options), navegadores web não permitem embutir youtube.com em iframe. No APK Android a WebView oficial abre em tela cheia.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="youtube_open_official_site"
                onClick={
                  nativeAndroid ? () => void handleReopenNativeWebView() : handleOpenExternalYouTube
                }
                className="w-full min-h-[48px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Youtube className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {nativeAndroid ? 'Abrir YouTube em tela cheia' : 'Abrir youtube.com'}
                </span>
              </button>

              {nativeAndroid ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-testid="youtube_open_custom_tab"
                    onClick={() => void openYouTubeCustomTab(YOUTUBE_OFFICIAL_HOME_URL)}
                    className="min-h-[48px] px-3 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#5C94FF]" aria-hidden="true" />
                    <span>Aba integrada</span>
                  </button>
                  <button
                    type="button"
                    data-testid="youtube_open_official_app"
                    onClick={() => void handleOpenOfficialYouTubeApp()}
                    className="min-h-[48px] px-3 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Youtube className="w-3.5 h-3.5 shrink-0 text-red-500" aria-hidden="true" />
                    <span>App YouTube</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}

          {nativeNote ? (
            <div className="rounded-xl bg-[#171B24] border border-amber-400/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
              <span>{nativeNote}</span>
            </div>
          ) : null}

          <form
            onSubmit={handleParseSubmit}
            className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 space-y-3"
          >
            <label
              htmlFor="youtube-url-input"
              className="block text-xs font-medium text-[#C5CDDC]"
            >
              Selecionar vídeo por link oficial ou ID
            </label>
            <div className="flex items-center gap-2">
              <input
                id="youtube-url-input"
                data-testid="youtube_url_input"
                type="text"
                value={urlInput}
                onChange={(event) => {
                  setUrlInput(event.target.value);
                  if (inputError) setInputError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="flex-1 min-w-0 min-h-[48px] rounded-xl bg-[#0D1017] border border-white/[0.12] px-3.5 text-sm text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none"
              />
              <button
                type="submit"
                data-testid="youtube_url_parse"
                aria-label="Identificar vídeo"
                className="min-h-[48px] min-w-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {inputError ? (
              <p className="text-xs text-amber-300 leading-relaxed">{inputError}</p>
            ) : null}
          </form>

          {previewVideo ? (
            <div
              data-testid="youtube_selected_preview"
              className="rounded-2xl bg-[#11141B] border border-[#5C94FF]/40 overflow-hidden"
            >
              <div className="aspect-video bg-black relative">
                <img
                  src={buildYouTubeThumbnailUrl(previewVideo.videoId)}
                  alt="Miniatura do vídeo selecionado"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 space-y-3">
                <div className="space-y-1">
                  <p className="text-xs text-[#7AA8FF] font-medium">
                    Vídeo identificado · ID: {previewVideo.videoId}
                  </p>
                  <p className="text-xs text-[#9AA5B8] break-all">
                    {previewVideo.videoUrl}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid="youtube_request_watch_button"
                  onClick={handleSendSelected}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isPaired
                      ? 'Solicitar autorização ao E'
                      : 'Pareie E para assistir junto'}
                  </span>
                </button>
              </div>
            </div>
          ) : null}

          <p className="text-[11px] text-[#7C879C] text-center leading-relaxed">
            Usa apenas o site e o player oficial do YouTube, sem extração de streams e sem contornar anúncios ou DRM. O login Google segue as políticas oficiais do Android.
          </p>
        </div>
      </main>
    </div>
  );
}
