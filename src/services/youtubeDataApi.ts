import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  YOUTUBE_CATALOG_CONNECTED_KEY,
  YOUTUBE_DATA_API_BASE,
  YOUTUBE_READONLY_SCOPE,
  YouTubeDataApiError,
  classifyYouTubeApiError,
  deriveUploadsPlaylistId,
  isLikelyShortVideo,
  isYouTubeAuthCanceledError,
  parseIsoDurationSec,
  pickBestThumbnail,
  sanitizeYouTubeErrorText,
  type YouTubeAccountSummary,
  type YouTubeCatalogChannel,
  type YouTubeCatalogPlaylist,
  type YouTubeCatalogVideo,
} from '../lib/youtubeCatalogHelpers';

const TOKEN_SOFT_TTL_MS = 50 * 60 * 1000;

let cachedAccessToken: string | null = null;
let cachedTokenExpiresAtMs = 0;

interface YouTubeThumbsMap {
  default?: { url?: string };
  medium?: { url?: string };
  high?: { url?: string };
  standard?: { url?: string };
}

interface YouTubeApiListResponse<T> {
  items?: T[];
  nextPageToken?: string;
}

interface RawChannelItem {
  id?: string;
  snippet?: {
    title?: string;
    thumbnails?: YouTubeThumbsMap;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

interface RawSubscriptionItem {
  snippet?: {
    title?: string;
    resourceId?: { channelId?: string };
    thumbnails?: YouTubeThumbsMap;
  };
}

interface RawPlaylistItem {
  id?: string;
  snippet?: {
    title?: string;
    thumbnails?: YouTubeThumbsMap;
  };
  contentDetails?: {
    itemCount?: number;
  };
}

interface RawPlaylistEntry {
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    videoOwnerChannelTitle?: string;
    videoOwnerChannelId?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: YouTubeThumbsMap;
    resourceId?: { videoId?: string };
  };
  contentDetails?: {
    videoId?: string;
    videoPublishedAt?: string;
  };
}

interface RawSearchItem {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: YouTubeThumbsMap;
  };
}

interface RawVideoItem {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: YouTubeThumbsMap;
  };
  contentDetails?: {
    duration?: string;
  };
  status?: {
    embeddable?: boolean;
    privacyStatus?: string;
  };
}

function saveConnectedFlag(connected: boolean): void {
  try {
    if (connected) {
      window.localStorage.setItem(YOUTUBE_CATALOG_CONNECTED_KEY, '1');
    } else {
      window.localStorage.removeItem(YOUTUBE_CATALOG_CONNECTED_KEY);
    }
  } catch {
    // armazenamento indisponível
  }
}

export function wasYouTubeCatalogConnectedBefore(): boolean {
  try {
    return window.localStorage.getItem(YOUTUBE_CATALOG_CONNECTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function getCachedYouTubeAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (Date.now() >= cachedTokenExpiresAtMs) {
    cachedAccessToken = null;
    cachedTokenExpiresAtMs = 0;
    return null;
  }
  return cachedAccessToken;
}

export function clearYouTubeCatalogSession(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAtMs = 0;
  saveConnectedFlag(false);
}

/**
 * Solicita autorização OAuth oficial do Google para leitura da conta YouTube (`youtube.readonly`).
 * Não altera o usuário autenticado no Firebase Auth do H (`skipNativeAuth: true`).
 */
export async function authorizeYouTubeReadonly(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const result = await FirebaseAuthentication.signInWithGoogle({
        skipNativeAuth: true,
        scopes: [YOUTUBE_READONLY_SCOPE],
      });
      const token = result.credential?.accessToken?.trim() || '';
      if (!token) {
        throw new YouTubeDataApiError(
          'insufficient_scope',
          'O Google não devolveu permissão de leitura do YouTube. Verifique o escopo youtube.readonly e tente novamente.',
        );
      }
      cachedAccessToken = token;
      cachedTokenExpiresAtMs = Date.now() + TOKEN_SOFT_TTL_MS;
      saveConnectedFlag(true);
      return token;
    } catch (err) {
      if (err instanceof YouTubeDataApiError) throw err;
      if (isYouTubeAuthCanceledError(err)) {
        throw new YouTubeDataApiError('canceled', 'Autorização cancelada.', 0);
      }
      const safeMsg = sanitizeYouTubeErrorText(
        err instanceof Error ? err.message : String(err ?? ''),
      );
      throw new YouTubeDataApiError(
        'unknown',
        safeMsg
          ? `Não foi possível autorizar o YouTube: ${safeMsg}`
          : 'Não foi possível autorizar sua conta Google para o YouTube.',
      );
    }
  }

  // Fallback web oficial usando provedor separado para não afetar o login principal do H
  try {
    const provider = new GoogleAuthProvider();
    provider.addScope(YOUTUBE_READONLY_SCOPE);
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    const token = oauthCred?.accessToken?.trim() || '';
    if (!token) {
      throw new YouTubeDataApiError(
        'insufficient_scope',
        'Não foi possível obter a permissão de leitura do YouTube no navegador.',
      );
    }
    cachedAccessToken = token;
    cachedTokenExpiresAtMs = Date.now() + TOKEN_SOFT_TTL_MS;
    saveConnectedFlag(true);
    return token;
  } catch (err) {
    if (err instanceof YouTubeDataApiError) throw err;
    if (isYouTubeAuthCanceledError(err)) {
      throw new YouTubeDataApiError('canceled', 'Autorização cancelada.', 0);
    }
    throw new YouTubeDataApiError(
      'unknown',
      'Não foi possível autorizar sua conta Google para o YouTube.',
    );
  }
}

async function ytApiGet<T>(
  accessToken: string,
  endpoint: string,
  params: Record<string, string>,
): Promise<T> {
  const url = new URL(`${YOUTUBE_DATA_API_BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
  } catch {
    throw classifyYouTubeApiError(0, '');
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const classified = classifyYouTubeApiError(response.status, body);
    if (classified.kind === 'unauthorized') {
      cachedAccessToken = null;
      cachedTokenExpiresAtMs = 0;
    }
    throw classified;
  }

  return (await response.json()) as T;
}

function mapRawVideoToCatalog(
  item: RawVideoItem,
  filterShorts = true,
): YouTubeCatalogVideo | null {
  const videoId = item.id?.trim() || '';
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  const title = item.snippet?.title?.trim() || '';
  const description = item.snippet?.description ?? '';
  if (!title || title === 'Deleted video' || title === 'Private video') return null;

  const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
  if (filterShorts && isLikelyShortVideo({ durationSec, title, description })) {
    return null;
  }

  return {
    videoId,
    title,
    channelTitle: item.snippet?.channelTitle?.trim() || 'YouTube',
    channelId: item.snippet?.channelId?.trim() || null,
    thumbnailUrl: pickBestThumbnail(item.snippet?.thumbnails, videoId),
    publishedAt: item.snippet?.publishedAt ?? null,
    durationSec,
    embeddable: item.status?.embeddable !== false,
  };
}

/**
 * Busca duração, status embeddable e filtra Shorts em lote (1 unidade de cota até 50 vídeos).
 */
async function enrichAndFilterVideos(
  accessToken: string,
  videoIds: string[],
): Promise<YouTubeCatalogVideo[]> {
  const uniqueIds = Array.from(
    new Set(videoIds.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id))),
  ).slice(0, 50);
  if (uniqueIds.length === 0) return [];

  const data = await ytApiGet<YouTubeApiListResponse<RawVideoItem>>(
    accessToken,
    'videos',
    {
      part: 'snippet,contentDetails,status',
      id: uniqueIds.join(','),
      maxResults: '50',
    },
  );

  const byId = new Map<string, YouTubeCatalogVideo>();
  for (const raw of data.items ?? []) {
    const mapped = mapRawVideoToCatalog(raw, true);
    if (mapped) {
      byId.set(mapped.videoId, mapped);
    }
  }

  // Preserva a ordem original da lista/busca
  const ordered: YouTubeCatalogVideo[] = [];
  for (const id of uniqueIds) {
    const v = byId.get(id);
    if (v) ordered.push(v);
  }
  return ordered;
}

export async function fetchAuthenticatedChannelSummary(
  accessToken: string,
): Promise<YouTubeAccountSummary | null> {
  try {
    const data = await ytApiGet<YouTubeApiListResponse<RawChannelItem>>(
      accessToken,
      'channels',
      {
        part: 'snippet',
        mine: 'true',
        maxResults: '1',
      },
    );
    const ch = data.items?.[0];
    if (!ch?.snippet?.title) return null;
    return {
      title: ch.snippet.title,
      avatarUrl: pickBestThumbnail(ch.snippet.thumbnails, null) || null,
    };
  } catch (err) {
    if (err instanceof YouTubeDataApiError && err.kind === 'unauthorized') {
      throw err;
    }
    return null;
  }
}

export async function fetchMySubscriptions(
  accessToken: string,
  pageToken?: string,
): Promise<{ channels: YouTubeCatalogChannel[]; nextPageToken: string | null }> {
  const params: Record<string, string> = {
    part: 'snippet',
    mine: 'true',
    maxResults: '30',
    order: 'relevance',
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytApiGet<YouTubeApiListResponse<RawSubscriptionItem>>(
    accessToken,
    'subscriptions',
    params,
  );

  const channels: YouTubeCatalogChannel[] = [];
  for (const item of data.items ?? []) {
    const channelId = item.snippet?.resourceId?.channelId?.trim() || '';
    const title = item.snippet?.title?.trim() || '';
    if (!channelId || !title) continue;
    channels.push({
      channelId,
      title,
      thumbnailUrl: pickBestThumbnail(item.snippet?.thumbnails, null) || null,
      uploadsPlaylistId: deriveUploadsPlaylistId(channelId),
    });
  }

  return {
    channels,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function fetchPlaylistVideos(
  accessToken: string,
  playlistId: string,
  pageToken?: string,
  maxResults = 25,
): Promise<{ videos: YouTubeCatalogVideo[]; nextPageToken: string | null }> {
  const params: Record<string, string> = {
    part: 'snippet,contentDetails',
    playlistId,
    maxResults: String(Math.min(50, Math.max(1, maxResults))),
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytApiGet<YouTubeApiListResponse<RawPlaylistEntry>>(
    accessToken,
    'playlistItems',
    params,
  );

  const ids: string[] = [];
  for (const item of data.items ?? []) {
    const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
    if (vid) ids.push(vid);
  }

  const videos = await enrichAndFilterVideos(accessToken, ids);
  return {
    videos,
    nextPageToken: data.nextPageToken ?? null,
  };
}

/**
 * Carrega os vídeos mais recentes dos canais inscritos consultando playlists UU... (baixo custo de cota).
 */
export async function fetchRecentUploadsFromChannels(
  accessToken: string,
  channels: YouTubeCatalogChannel[],
  maxChannels = 10,
): Promise<YouTubeCatalogVideo[]> {
  const candidates = channels
    .map((c) => c.uploadsPlaylistId)
    .filter((id): id is string => Boolean(id))
    .slice(0, maxChannels);
  if (candidates.length === 0) return [];

  const perChannelResults = await Promise.allSettled(
    candidates.map((playlistId) =>
      ytApiGet<YouTubeApiListResponse<RawPlaylistEntry>>(
        accessToken,
        'playlistItems',
        {
          part: 'contentDetails',
          playlistId,
          maxResults: '4',
        },
      ),
    ),
  );

  const ids: string[] = [];
  for (const res of perChannelResults) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value.items ?? []) {
      const vid = item.contentDetails?.videoId;
      if (vid) ids.push(vid);
    }
  }

  // Enriquecimento único em lote (1 unidade de cota)
  const uniqueIds = Array.from(new Set(ids)).slice(0, 50);
  const videos = await enrichAndFilterVideos(accessToken, uniqueIds);
  return videos.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });
}

export async function fetchMyPlaylists(
  accessToken: string,
  pageToken?: string,
): Promise<{ playlists: YouTubeCatalogPlaylist[]; nextPageToken: string | null }> {
  const params: Record<string, string> = {
    part: 'snippet,contentDetails',
    mine: 'true',
    maxResults: '30',
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytApiGet<YouTubeApiListResponse<RawPlaylistItem>>(
    accessToken,
    'playlists',
    params,
  );

  const playlists: YouTubeCatalogPlaylist[] = [];
  for (const item of data.items ?? []) {
    const playlistId = item.id?.trim() || '';
    const title = item.snippet?.title?.trim() || '';
    if (!playlistId || !title) continue;
    playlists.push({
      playlistId,
      title,
      thumbnailUrl: pickBestThumbnail(item.snippet?.thumbnails, null) || null,
      itemCount: Number(item.contentDetails?.itemCount ?? 0),
    });
  }

  return {
    playlists,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function fetchLikedVideos(
  accessToken: string,
  pageToken?: string,
): Promise<{ videos: YouTubeCatalogVideo[]; nextPageToken: string | null }> {
  const params: Record<string, string> = {
    part: 'snippet,contentDetails,status',
    myRating: 'like',
    maxResults: '30',
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytApiGet<YouTubeApiListResponse<RawVideoItem>>(
    accessToken,
    'videos',
    params,
  );

  const videos: YouTubeCatalogVideo[] = [];
  for (const item of data.items ?? []) {
    const mapped = mapRawVideoToCatalog(item, true);
    if (mapped) videos.push(mapped);
  }

  return {
    videos,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function searchYouTubeVideos(
  accessToken: string,
  query: string,
  pageToken?: string,
): Promise<{ videos: YouTubeCatalogVideo[]; nextPageToken: string | null }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { videos: [], nextPageToken: null };
  }

  const params: Record<string, string> = {
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: '25',
    q: trimmed,
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytApiGet<YouTubeApiListResponse<RawSearchItem>>(
    accessToken,
    'search',
    params,
  );

  const ids: string[] = [];
  for (const item of data.items ?? []) {
    const vid = item.id?.videoId;
    if (vid) ids.push(vid);
  }

  const videos = await enrichAndFilterVideos(accessToken, ids);
  return {
    videos,
    nextPageToken: data.nextPageToken ?? null,
  };
}
