import {
  buildSelectedVideoFromUrlOrId,
  type YouTubeSelectedVideo,
} from './youtubeHelpers';

export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const YOUTUBE_DATA_API_BASE = 'https://www.googleapis.com/youtube/v3';
export const YOUTUBE_CATALOG_CONNECTED_KEY = 'he_yt_catalog_connected_v1';

export type YouTubeCatalogTab = 'subscriptions' | 'playlists' | 'liked' | 'search';

export interface YouTubeCatalogChannel {
  channelId: string;
  title: string;
  thumbnailUrl: string | null;
  uploadsPlaylistId: string | null;
}

export interface YouTubeCatalogPlaylist {
  playlistId: string;
  title: string;
  thumbnailUrl: string | null;
  itemCount: number;
}

export interface YouTubeCatalogVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId: string | null;
  thumbnailUrl: string;
  publishedAt: string | null;
  durationSec: number | null;
  embeddable: boolean;
}

export interface YouTubeAccountSummary {
  title: string;
  avatarUrl: string | null;
}

export type YouTubeDataApiErrorKind =
  | 'unauthorized'
  | 'api_disabled'
  | 'quota_exceeded'
  | 'insufficient_scope'
  | 'forbidden'
  | 'network'
  | 'canceled'
  | 'unknown';

export class YouTubeDataApiError extends Error {
  readonly kind: YouTubeDataApiErrorKind;
  readonly status: number;

  constructor(kind: YouTubeDataApiErrorKind, message: string, status = 0) {
    super(message);
    this.name = 'YouTubeDataApiError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Remove potenciais tokens ou headers sensíveis antes de exibir qualquer erro na interface.
 */
export function sanitizeYouTubeErrorText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [oculto]')
    .replace(/(access_?token|id_?token|refresh_?token)\s*[:=]\s*[^\s,;"]+/gi, '$1=[oculto]')
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[oculto]')
    .trim();
}

/**
 * Converte duração ISO 8601 do YouTube (ex.: "PT1H2M30S", "PT45S") em segundos.
 */
export function parseIsoDurationSec(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(iso.trim());
  if (!match) return null;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return Number.isFinite(total) && total >= 0 ? total : null;
}

/**
 * Formata segundos em mm:ss ou h:mm:ss para exibição compacta na miniatura.
 */
export function formatDurationBadge(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) {
    return `${h}:${pad(m)}:${pad(s)}`;
  }
  return `${m}:${pad(s)}`;
}

/**
 * Identifica vídeos curtos/Shorts para mantê-los fora do catálogo conjunto H ↔ E.
 */
export function isLikelyShortVideo(input: {
  durationSec?: number | null;
  title?: string | null;
  description?: string | null;
}): boolean {
  const title = (input.title ?? '').toLowerCase();
  const description = (input.description ?? '').toLowerCase();
  if (/#shorts\b/.test(title) || /#short\b/.test(title)) {
    return true;
  }
  if (
    typeof input.durationSec === 'number' &&
    input.durationSec > 0 &&
    input.durationSec <= 60
  ) {
    return true;
  }
  if (
    typeof input.durationSec === 'number' &&
    input.durationSec > 60 &&
    input.durationSec <= 180 &&
    /#shorts\b/.test(description)
  ) {
    return true;
  }
  return false;
}

/**
 * Deriva a playlist oficial de uploads (UU...) a partir de um channelId (UC...).
 * Consultar playlistItems custa 1 unidade de cota (vs. 100 do search.list).
 */
export function deriveUploadsPlaylistId(channelId: string | null | undefined): string | null {
  if (!channelId || typeof channelId !== 'string') return null;
  const trimmed = channelId.trim();
  if (trimmed.startsWith('UC') && trimmed.length >= 22) {
    return `UU${trimmed.slice(2)}`;
  }
  return null;
}

/**
 * Formata data ISO de publicação em rótulo curto pt-BR.
 */
export function formatCompactPublishedDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin >= 0 && diffMin < 60) {
    return `há ${Math.max(1, diffMin)} min`;
  }
  const diffH = Math.floor(diffMin / 60);
  if (diffH >= 0 && diffH < 24) {
    return `há ${diffH} h`;
  }
  const diffD = Math.floor(diffH / 24);
  if (diffD >= 0 && diffD < 30) {
    return `há ${diffD} d`;
  }
  try {
    return new Date(ts).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

/**
 * Classifica erros HTTP reais da YouTube Data API v3 em mensagens claras em português.
 */
export function classifyYouTubeApiError(
  status: number,
  rawBody: string,
): YouTubeDataApiError {
  const safe = sanitizeYouTubeErrorText(rawBody);
  const lower = safe.toLowerCase();

  let reason = '';
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: {
        message?: string;
        status?: string;
        errors?: Array<{ reason?: string; message?: string }>;
      };
    };
    reason = (
      parsed.error?.errors?.[0]?.reason ||
      parsed.error?.status ||
      ''
    ).toLowerCase();
  } catch {
    // corpo não JSON
  }

  if (status === 401) {
    return new YouTubeDataApiError(
      'unauthorized',
      'Sua sessão do YouTube expirou. Toque em reconectar para continuar.',
      status,
    );
  }

  if (
    status === 403 &&
    (reason.includes('accessnotconfigured') ||
      lower.includes('has not been used in project') ||
      lower.includes('service_disabled') ||
      lower.includes('api has not been used') ||
      lower.includes('disabled'))
  ) {
    return new YouTubeDataApiError(
      'api_disabled',
      'Ative a YouTube Data API v3 no Google Cloud Console deste projeto Firebase para carregar sua conta aqui.',
      status,
    );
  }

  if (
    status === 403 &&
    (reason.includes('quotaexceeded') ||
      reason.includes('dailylimitexceeded') ||
      lower.includes('quota'))
  ) {
    return new YouTubeDataApiError(
      'quota_exceeded',
      'A cota diária gratuita da YouTube Data API v3 foi atingida. Tente novamente mais tarde ou abra no navegador.',
      status,
    );
  }

  if (
    status === 403 &&
    (reason.includes('insufficientpermissions') ||
      lower.includes('insufficient authentication scopes') ||
      lower.includes('access_token_scope_insufficient'))
  ) {
    return new YouTubeDataApiError(
      'insufficient_scope',
      'É preciso autorizar a leitura da sua conta do YouTube (permissão youtube.readonly). Toque em reconectar.',
      status,
    );
  }

  if (status === 403) {
    return new YouTubeDataApiError(
      'forbidden',
      'O Google recusou o acesso à sua conta do YouTube. Verifique se o escopo youtube.readonly está liberado no projeto.',
      status,
    );
  }

  if (status === 0) {
    return new YouTubeDataApiError(
      'network',
      'Sem conexão para carregar seus vídeos do YouTube agora.',
      0,
    );
  }

  return new YouTubeDataApiError(
    'unknown',
    `Não foi possível consultar o YouTube agora (HTTP ${status}).`,
    status,
  );
}

/**
 * Converte um item do catálogo no formato oficial esperado pelo player atual do H.
 */
export function buildCatalogSelectedVideo(
  item: YouTubeCatalogVideo,
): YouTubeSelectedVideo | null {
  return buildSelectedVideoFromUrlOrId(item.videoId, item.title || null);
}

export interface YouTubeThumbnailsMap {
  default?: { url?: string };
  medium?: { url?: string };
  high?: { url?: string };
  standard?: { url?: string };
}

/**
 * Seleciona a melhor miniatura disponível devolvida pela API oficial.
 */
export function pickBestThumbnail(
  thumbs: YouTubeThumbnailsMap | null | undefined,
  fallbackVideoId?: string | null,
): string {
  if (thumbs) {
    const candidate =
      thumbs.high?.url ||
      thumbs.medium?.url ||
      thumbs.standard?.url ||
      thumbs.default?.url;
    if (candidate && /^https:\/\//i.test(candidate)) {
      return candidate;
    }
  }
  if (fallbackVideoId && /^[A-Za-z0-9_-]{11}$/.test(fallbackVideoId)) {
    return `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`;
  }
  return '';
}

export function isYouTubeAuthCanceledError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('canceled') ||
    msg.includes('cancelled') ||
    msg.includes('sign_in_canceled') ||
    msg.includes('popup-closed-by-user') ||
    msg.includes('popup_closed')
  );
}
