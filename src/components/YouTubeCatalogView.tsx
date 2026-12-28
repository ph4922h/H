import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Globe,
  Heart,
  ListVideo,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Users,
  Youtube,
} from 'lucide-react';
import {
  YouTubeDataApiError,
  buildCatalogSelectedVideo,
  type YouTubeAccountSummary,
  type YouTubeCatalogChannel,
  type YouTubeCatalogPlaylist,
  type YouTubeCatalogTab,
  type YouTubeCatalogVideo,
} from '../lib/youtubeCatalogHelpers';
import type { YouTubeSelectedVideo } from '../lib/youtubeHelpers';
import {
  authorizeYouTubeReadonly,
  clearYouTubeCatalogSession,
  fetchAuthenticatedChannelSummary,
  fetchLikedVideos,
  fetchMyPlaylists,
  fetchMySubscriptions,
  fetchPlaylistVideos,
  fetchRecentUploadsFromChannels,
  getCachedYouTubeAccessToken,
  searchYouTubeVideos,
} from '../services/youtubeDataApi';
import {
  YouTubePlaylistRowCard,
  YouTubeVideoRowCard,
} from './YouTubeCatalogItems';

interface YouTubeCatalogViewProps {
  isPaired: boolean;
  onSelectVideo: (video: YouTubeSelectedVideo) => void;
  onOpenWebFallback: () => void;
  onClose: () => void;
}

export function YouTubeCatalogView({
  isPaired,
  onSelectVideo,
  onOpenWebFallback,
  onClose,
}: YouTubeCatalogViewProps) {
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getCachedYouTubeAccessToken(),
  );
  const [authLoading, setAuthLoading] = useState(false);
  const [account, setAccount] = useState<YouTubeAccountSummary | null>(null);
  const [tab, setTab] = useState<YouTubeCatalogTab>('subscriptions');
  const [error, setError] = useState<YouTubeDataApiError | null>(null);
  const [pairingHint, setPairingHint] = useState<string | null>(null);

  // Inscrições
  const [channels, setChannels] = useState<YouTubeCatalogChannel[]>([]);
  const [selectedChannel, setSelectedChannel] =
    useState<YouTubeCatalogChannel | null>(null);
  const [subVideos, setSubVideos] = useState<YouTubeCatalogVideo[]>([]);
  const [subNextToken, setSubNextToken] = useState<string | null>(null);

  // Playlists
  const [playlists, setPlaylists] = useState<YouTubeCatalogPlaylist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] =
    useState<YouTubeCatalogPlaylist | null>(null);
  const [playlistVideos, setPlaylistVideos] = useState<YouTubeCatalogVideo[]>([]);
  const [playlistNextToken, setPlaylistNextToken] = useState<string | null>(null);

  // Curtidos
  const [likedVideos, setLikedVideos] = useState<YouTubeCatalogVideo[]>([]);
  const [likedNextToken, setLikedNextToken] = useState<string | null>(null);

  // Busca
  const [searchInput, setSearchInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchVideos, setSearchVideos] = useState<YouTubeCatalogVideo[]>([]);
  const [searchNextToken, setSearchNextToken] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedTabsRef = useRef<Set<YouTubeCatalogTab>>(new Set());

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof YouTubeDataApiError) {
      if (err.kind === 'unauthorized') {
        setAccessToken(null);
      }
      if (err.kind !== 'canceled') {
        setError(err);
      }
      return;
    }
    setError(
      new YouTubeDataApiError(
        'unknown',
        'Não foi possível carregar sua conta do YouTube agora.',
      ),
    );
  }, []);

  const loadAccountSummary = useCallback(
    async (token: string) => {
      try {
        const info = await fetchAuthenticatedChannelSummary(token);
        if (info) setAccount(info);
      } catch (err) {
        handleApiError(err);
      }
    },
    [handleApiError],
  );

  const loadSubscriptions = useCallback(
    async (token: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchMySubscriptions(token);
        setChannels(res.channels);
        setSelectedChannel(null);
        setSubNextToken(null);
        const recent = await fetchRecentUploadsFromChannels(token, res.channels);
        setSubVideos(recent);
        loadedTabsRef.current.add('subscriptions');
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
      }
    },
    [handleApiError],
  );

  const loadChannelVideos = useCallback(
    async (
      token: string,
      channel: YouTubeCatalogChannel,
      pageToken?: string,
    ) => {
      if (!channel.uploadsPlaylistId) return;
      if (pageToken) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchPlaylistVideos(
          token,
          channel.uploadsPlaylistId,
          pageToken,
        );
        setSelectedChannel(channel);
        setSubVideos((prev) => (pageToken ? [...prev, ...res.videos] : res.videos));
        setSubNextToken(res.nextPageToken);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [handleApiError],
  );

  const loadPlaylists = useCallback(
    async (token: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchMyPlaylists(token);
        setPlaylists(res.playlists);
        setSelectedPlaylist(null);
        setPlaylistVideos([]);
        setPlaylistNextToken(null);
        loadedTabsRef.current.add('playlists');
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
      }
    },
    [handleApiError],
  );

  const loadPlaylistItems = useCallback(
    async (
      token: string,
      playlist: YouTubeCatalogPlaylist,
      pageToken?: string,
    ) => {
      if (pageToken) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchPlaylistVideos(token, playlist.playlistId, pageToken);
        setSelectedPlaylist(playlist);
        setPlaylistVideos((prev) =>
          pageToken ? [...prev, ...res.videos] : res.videos,
        );
        setPlaylistNextToken(res.nextPageToken);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [handleApiError],
  );

  const loadLiked = useCallback(
    async (token: string, pageToken?: string) => {
      if (pageToken) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchLikedVideos(token, pageToken);
        setLikedVideos((prev) => (pageToken ? [...prev, ...res.videos] : res.videos));
        setLikedNextToken(res.nextPageToken);
        loadedTabsRef.current.add('liked');
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [handleApiError],
  );

  const runSearch = useCallback(
    async (token: string, q: string, pageToken?: string) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      if (pageToken) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await searchYouTubeVideos(token, trimmed, pageToken);
        setSubmittedQuery(trimmed);
        setSearchVideos((prev) => (pageToken ? [...prev, ...res.videos] : res.videos));
        setSearchNextToken(res.nextPageToken);
        loadedTabsRef.current.add('search');
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [handleApiError],
  );

  const handleConnect = useCallback(async () => {
    setAuthLoading(true);
    setError(null);
    try {
      const token = await authorizeYouTubeReadonly();
      loadedTabsRef.current.clear();
      setAccessToken(token);
      void loadAccountSummary(token);
      await loadSubscriptions(token);
    } catch (err) {
      handleApiError(err);
    } finally {
      setAuthLoading(false);
    }
  }, [handleApiError, loadAccountSummary, loadSubscriptions]);

  const handleDisconnect = useCallback(() => {
    clearYouTubeCatalogSession();
    loadedTabsRef.current.clear();
    setAccessToken(null);
    setAccount(null);
    setChannels([]);
    setSelectedChannel(null);
    setSubVideos([]);
    setPlaylists([]);
    setSelectedPlaylist(null);
    setPlaylistVideos([]);
    setLikedVideos([]);
    setSearchVideos([]);
    setError(null);
  }, []);

  // Carrega dados iniciais se já existir token válido em memória
  useEffect(() => {
    if (!accessToken) return;
    if (!account) {
      void loadAccountSummary(accessToken);
    }
    if (tab === 'subscriptions' && !loadedTabsRef.current.has('subscriptions')) {
      void loadSubscriptions(accessToken);
    } else if (tab === 'playlists' && !loadedTabsRef.current.has('playlists')) {
      void loadPlaylists(accessToken);
    } else if (tab === 'liked' && !loadedTabsRef.current.has('liked')) {
      void loadLiked(accessToken);
    }
  }, [
    accessToken,
    account,
    loadAccountSummary,
    loadLiked,
    loadPlaylists,
    loadSubscriptions,
    tab,
  ]);

  const handleRefresh = useCallback(() => {
    if (!accessToken) {
      void handleConnect();
      return;
    }
    if (tab === 'subscriptions') {
      if (selectedChannel) {
        void loadChannelVideos(accessToken, selectedChannel);
      } else {
        void loadSubscriptions(accessToken);
      }
    } else if (tab === 'playlists') {
      if (selectedPlaylist) {
        void loadPlaylistItems(accessToken, selectedPlaylist);
      } else {
        void loadPlaylists(accessToken);
      }
    } else if (tab === 'liked') {
      void loadLiked(accessToken);
    } else if (tab === 'search' && submittedQuery) {
      void runSearch(accessToken, submittedQuery);
    }
  }, [
    accessToken,
    handleConnect,
    loadChannelVideos,
    loadLiked,
    loadPlaylistItems,
    loadPlaylists,
    loadSubscriptions,
    runSearch,
    selectedChannel,
    selectedPlaylist,
    submittedQuery,
    tab,
  ]);

  const handleHeaderBack = useCallback(() => {
    if (tab === 'playlists' && selectedPlaylist) {
      setSelectedPlaylist(null);
      setPlaylistVideos([]);
      setPlaylistNextToken(null);
      return;
    }
    if (tab === 'subscriptions' && selectedChannel && accessToken) {
      setSelectedChannel(null);
      void loadSubscriptions(accessToken);
      return;
    }
    onClose();
  }, [accessToken, loadSubscriptions, onClose, selectedChannel, selectedPlaylist, tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleHeaderBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleHeaderBack]);

  const handlePickVideo = useCallback(
    (item: YouTubeCatalogVideo) => {
      if (!isPaired) {
        setPairingHint('Pareie com o dispositivo E para assistir junto.');
        return;
      }
      const selected = buildCatalogSelectedVideo(item);
      if (selected) {
        setPairingHint(null);
        onSelectVideo(selected);
      }
    },
    [isPaired, onSelectVideo],
  );

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !searchInput.trim()) return;
    void runSearch(accessToken, searchInput);
  };

  return (
    <div
      data-testid="youtube_catalog_screen"
      className="fixed inset-0 z-[63] bg-[#0F0F0F] text-[#F1F1F1] flex flex-col"
      style={{
        paddingTop: 'max(0.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Cabeçalho #0F0F0F sem divisória: apenas seta transparente à esquerda */}
      <header className="px-2 pt-2 pb-1 flex items-center justify-between shrink-0">
        <button
          type="button"
          data-testid="youtube_catalog_back_button"
          onClick={handleHeaderBack}
          aria-label="Voltar"
          className="min-h-[48px] min-w-[48px] bg-transparent text-[#5C94FF] hover:opacity-80 flex items-center justify-center cursor-pointer"
        >
          <ArrowLeft className="w-6 h-6" aria-hidden="true" />
        </button>

        {accessToken ? (
          <div className="flex items-center gap-1">
            {account?.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={account.title}
                title={account.title}
                className="w-7 h-7 rounded-full object-cover mr-1"
              />
            ) : null}
            <button
              type="button"
              data-testid="youtube_catalog_refresh_button"
              onClick={handleRefresh}
              aria-label="Atualizar"
              className="min-h-[48px] min-w-[48px] bg-transparent text-[#AAAAAA] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <RefreshCw
                className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              data-testid="youtube_catalog_disconnect_button"
              onClick={handleDisconnect}
              aria-label="Desconectar conta do YouTube"
              title="Desconectar YouTube"
              className="min-h-[48px] min-w-[48px] bg-transparent text-[#AAAAAA] hover:text-rose-400 flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </header>

      {/* Estado não conectado */}
      {!accessToken ? (
        <main className="flex-1 flex flex-col items-center justify-center px-6 text-center gap-5">
          <div className="w-16 h-16 rounded-2xl bg-[#FF0000]/15 flex items-center justify-center">
            <Youtube className="w-9 h-9 text-[#FF0000]" aria-hidden="true" />
          </div>
          <div className="max-w-sm space-y-2">
            <h1 className="text-lg font-semibold text-[#F1F1F1]">
              Escolha um vídeo da sua conta
            </h1>
            <p className="text-sm text-[#AAAAAA] leading-relaxed">
              Veja suas inscrições, playlists e curtidos sem Shorts. Ao tocar em um
              vídeo, ele abre no player atual sincronizado com o E.
            </p>
          </div>

          {error ? (
            <p
              data-testid="youtube_catalog_error"
              className="max-w-sm rounded-xl bg-amber-500/10 border border-amber-400/25 px-4 py-3 text-xs text-amber-200 leading-relaxed"
            >
              {error.message}
            </p>
          ) : null}

          <button
            type="button"
            data-testid="youtube_catalog_connect_btn"
            disabled={authLoading}
            onClick={() => void handleConnect()}
            className="min-h-[48px] px-6 rounded-full bg-[#F1F1F1] text-[#0F0F0F] font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-white disabled:opacity-60 cursor-pointer"
          >
            {authLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Youtube className="w-4 h-4 text-[#FF0000]" aria-hidden="true" />
            )}
            <span>{authLoading ? 'Conectando...' : 'Conectar conta Google'}</span>
          </button>

          <button
            type="button"
            data-testid="youtube_catalog_fallback_browser_btn"
            onClick={onOpenWebFallback}
            className="min-h-[48px] px-4 bg-transparent text-[#AAAAAA] hover:text-white text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4" aria-hidden="true" />
            <span>Abrir no navegador</span>
          </button>
        </main>
      ) : (
        <>
          {/* Abas do catálogo (sem Shorts) */}
          <nav
            aria-label="Seções da sua conta YouTube"
            className="px-3 pb-2 flex items-center gap-2 overflow-x-auto shrink-0"
          >
            {(
              [
                { id: 'subscriptions', label: 'Inscrições', Icon: Users },
                { id: 'playlists', label: 'Playlists', Icon: ListVideo },
                { id: 'liked', label: 'Curtidos', Icon: Heart },
                { id: 'search', label: 'Buscar', Icon: Search },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`youtube_catalog_tab_${id}`}
                  onClick={() => {
                    setError(null);
                    setTab(id);
                  }}
                  className={`min-h-[48px] px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#F1F1F1] text-[#0F0F0F]'
                      : 'bg-[#272727] text-[#F1F1F1] hover:bg-[#3A3A3A]'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {pairingHint ? (
            <div className="mx-3 mb-2 rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2 text-xs text-amber-200">
              {pairingHint}
            </div>
          ) : null}

          <main className="flex-1 overflow-y-auto px-3 pb-6 space-y-3">
            {tab === 'search' ? (
              <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 pt-1">
                <input
                  type="search"
                  data-testid="youtube_catalog_search_input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Buscar vídeos no YouTube..."
                  className="flex-1 min-h-[48px] rounded-full bg-[#222222] text-[#F1F1F1] placeholder:text-[#8E8E8E] px-4 text-sm outline-none focus:ring-1 focus:ring-[#5C94FF]"
                />
                <button
                  type="submit"
                  data-testid="youtube_catalog_search_submit"
                  disabled={loading || !searchInput.trim()}
                  aria-label="Buscar"
                  className="min-h-[48px] min-w-[48px] rounded-full bg-[#272727] hover:bg-[#3A3A3A] text-[#F1F1F1] flex items-center justify-center disabled:opacity-50 cursor-pointer"
                >
                  <Search className="w-5 h-5" aria-hidden="true" />
                </button>
              </form>
            ) : null}

            {/* Faixa horizontal de canais inscritos */}
            {tab === 'subscriptions' && channels.length > 0 ? (
              <div className="flex items-start gap-3 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => {
                    if (selectedChannel && accessToken) {
                      void loadSubscriptions(accessToken);
                    }
                  }}
                  className="min-w-[56px] flex flex-col items-center gap-1 cursor-pointer shrink-0"
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center text-xs font-semibold ${
                      !selectedChannel
                        ? 'bg-[#F1F1F1] text-[#0F0F0F]'
                        : 'bg-[#272727] text-[#F1F1F1]'
                    }`}
                  >
                    Todos
                  </div>
                </button>
                {channels.map((ch) => {
                  const active = selectedChannel?.channelId === ch.channelId;
                  return (
                    <button
                      key={ch.channelId}
                      type="button"
                      onClick={() => void loadChannelVideos(accessToken, ch)}
                      className="w-14 flex flex-col items-center gap-1 cursor-pointer shrink-0"
                    >
                      <div
                        className={`w-12 h-12 rounded-full overflow-hidden bg-[#272727] ${
                          active ? 'ring-2 ring-[#5C94FF]' : ''
                        }`}
                      >
                        {ch.thumbnailUrl ? (
                          <img
                            src={ch.thumbnailUrl}
                            alt={ch.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                      <span className="text-[10px] text-[#AAAAAA] truncate w-full text-center">
                        {ch.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {tab === 'playlists' && selectedPlaylist ? (
              <div className="flex items-center gap-2 px-1">
                <span className="text-sm font-semibold text-[#F1F1F1] truncate">
                  {selectedPlaylist.title}
                </span>
              </div>
            ) : null}

            {error ? (
              <div
                data-testid="youtube_catalog_error"
                className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-4 space-y-3 text-center"
              >
                <p className="text-xs text-amber-200 leading-relaxed">{error.message}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={
                      error.kind === 'unauthorized' || error.kind === 'insufficient_scope'
                        ? () => void handleConnect()
                        : handleRefresh
                    }
                    className="min-h-[48px] px-4 rounded-full bg-[#F1F1F1] text-[#0F0F0F] text-xs font-semibold cursor-pointer"
                  >
                    {error.kind === 'unauthorized' || error.kind === 'insufficient_scope'
                      ? 'Reconectar'
                      : 'Tentar novamente'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWebFallback}
                    className="min-h-[48px] px-4 rounded-full bg-[#272727] text-[#F1F1F1] text-xs font-medium cursor-pointer"
                  >
                    Abrir no navegador
                  </button>
                </div>
              </div>
            ) : loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#AAAAAA]">
                <Loader2 className="w-6 h-6 animate-spin text-[#5C94FF]" aria-hidden="true" />
                <span className="text-xs">Carregando...</span>
              </div>
            ) : tab === 'subscriptions' ? (
              subVideos.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#AAAAAA]">
                  Nenhum vídeo encontrado nas suas inscrições.
                </p>
              ) : (
                <div className="space-y-1">
                  {subVideos.map((v) => (
                    <YouTubeVideoRowCard
                      key={v.videoId}
                      video={v}
                      onSelect={handlePickVideo}
                    />
                  ))}
                  {selectedChannel && subNextToken ? (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadChannelVideos(accessToken, selectedChannel, subNextToken)
                      }
                      className="w-full min-h-[48px] rounded-full bg-[#272727] hover:bg-[#3A3A3A] text-xs font-medium text-[#F1F1F1] mt-2 cursor-pointer disabled:opacity-50"
                    >
                      {loadingMore ? 'Carregando...' : 'Carregar mais'}
                    </button>
                  ) : null}
                </div>
              )
            ) : tab === 'playlists' ? (
              !selectedPlaylist ? (
                playlists.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#AAAAAA]">
                    Nenhuma playlist encontrada na sua conta.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {playlists.map((pl) => (
                      <YouTubePlaylistRowCard
                        key={pl.playlistId}
                        playlist={pl}
                        onSelect={(p) => void loadPlaylistItems(accessToken, p)}
                      />
                    ))}
                  </div>
                )
              ) : playlistVideos.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#AAAAAA]">
                  Nenhum vídeo normal encontrado nesta playlist.
                </p>
              ) : (
                <div className="space-y-1">
                  {playlistVideos.map((v) => (
                    <YouTubeVideoRowCard
                      key={v.videoId}
                      video={v}
                      onSelect={handlePickVideo}
                    />
                  ))}
                  {playlistNextToken ? (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadPlaylistItems(
                          accessToken,
                          selectedPlaylist,
                          playlistNextToken,
                        )
                      }
                      className="w-full min-h-[48px] rounded-full bg-[#272727] hover:bg-[#3A3A3A] text-xs font-medium text-[#F1F1F1] mt-2 cursor-pointer disabled:opacity-50"
                    >
                      {loadingMore ? 'Carregando...' : 'Carregar mais'}
                    </button>
                  ) : null}
                </div>
              )
            ) : tab === 'liked' ? (
              likedVideos.length === 0 ? (
                <p className="py-10 text-center text-xs text-[#AAAAAA]">
                  Nenhum vídeo curtido encontrado.
                </p>
              ) : (
                <div className="space-y-1">
                  {likedVideos.map((v) => (
                    <YouTubeVideoRowCard
                      key={v.videoId}
                      video={v}
                      onSelect={handlePickVideo}
                    />
                  ))}
                  {likedNextToken ? (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void loadLiked(accessToken, likedNextToken)}
                      className="w-full min-h-[48px] rounded-full bg-[#272727] hover:bg-[#3A3A3A] text-xs font-medium text-[#F1F1F1] mt-2 cursor-pointer disabled:opacity-50"
                    >
                      {loadingMore ? 'Carregando...' : 'Carregar mais'}
                    </button>
                  ) : null}
                </div>
              )
            ) : searchVideos.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#AAAAAA]">
                {submittedQuery
                  ? 'Nenhum vídeo encontrado para essa busca.'
                  : 'Digite acima para buscar vídeos no YouTube.'}
              </p>
            ) : (
              <div className="space-y-1">
                {searchVideos.map((v) => (
                  <YouTubeVideoRowCard
                    key={v.videoId}
                    video={v}
                    onSelect={handlePickVideo}
                  />
                ))}
                {searchNextToken ? (
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                      void runSearch(accessToken, submittedQuery, searchNextToken)
                    }
                    className="w-full min-h-[48px] rounded-full bg-[#272727] hover:bg-[#3A3A3A] text-xs font-medium text-[#F1F1F1] mt-2 cursor-pointer disabled:opacity-50"
                  >
                    {loadingMore ? 'Carregando...' : 'Carregar mais'}
                  </button>
                ) : null}
              </div>
            )}
          </main>
        </>
      )}
    </div>
  );
}
