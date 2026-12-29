export const YOUTUBE_OFFICIAL_HOME_URL = 'https://www.youtube.com/';
export const YOUTUBE_AUTH_PROMPT_TEXT = 'Quer assistir a um vídeo?';
export const YOUTUBE_AUTH_TIMEOUT_MS = 30_000;
export const YOUTUBE_AUTH_EXPIRED_MESSAGE =
  'Não foi possível obter confirmação de E.';
export const YOUTUBE_SYNC_INTERVAL_MS = 5_000;
export const YOUTUBE_DRIFT_THRESHOLD_SEC = 5.0;
export const YOUTUBE_PREFERRED_QUALITY = 'hd1080';
export const YOUTUBE_READY_TIMEOUT_MS = 30_000;
export const YOUTUBE_SHORTS_BLOCKED_MESSAGE =
  'Shorts não estão disponíveis para reprodução conjunta. Escolha um vídeo normal do YouTube.';
export const MAX_ACTION_SEQ = 100_000_000;
export const YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE =
  'Limite de sequência de sincronização atingido. Encerre e inicie uma nova sessão.';

export type YouTubeSignalStatus =
  | 'idle'
  | 'waiting_auth'
  | 'authorized'
  | 'preparing'
  | 'playing'
  | 'paused'
  | 'syncing'
  | 'minimized'
  | 'ending'
  | 'ended'
  | 'rejected'
  | 'expired'
  | 'error';

export type YouTubeUiPhase =
  | 'idle'
  | 'waiting_auth'
  | 'authorized'
  | 'preparing'
  | 'playing'
  | 'paused'
  | 'syncing'
  | 'minimized'
  | 'ending'
  | 'ended'
  | 'rejected'
  | 'expired'
  | 'error';

export interface YouTubeSignalPayload {
  type: 'youtube_sync';
  status: YouTubeSignalStatus;
  fromUid: string;
  toUid: string;
  originUid: string;
  requestId: string;
  sessionId: string | null;
  actionSeq: number;
  videoId: string | null;
  videoUrl: string | null;
  videoTitle: string | null;
  promptText: string | null;
  positionSec: number;
  playbackRate: number;
  preferredQuality: string;
  hReady: boolean;
  eReady: boolean;
  hPlaying: boolean;
  ePlaying: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAtMs: number | null;
  refTimeMs: number;
}

export interface YouTubeSignalDoc extends YouTubeSignalPayload {
  updatedAt?: unknown;
}

export interface YouTubeSelectedVideo {
  videoId: string;
  videoUrl: string;
  title: string | null;
  listId?: string | null;
  listIndex?: number | null;
}

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

const GOOGLE_AUTH_HOSTS = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
  'oauth2.googleapis.com',
  'myaccount.google.com',
]);

/**
 * Identifica URLs oficiais de YouTube Shorts para bloqueio completo na integração H ↔ E.
 */
export function isYouTubeShortsUrl(rawInput: string): boolean {
  const input = rawInput.trim();
  if (!input) return false;

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    try {
      parsed = new URL(`https://${input}`);
    } catch {
      return false;
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    return false;
  }

  const path = parsed.pathname.toLowerCase();
  return path === '/shorts' || path.startsWith('/shorts/');
}

/**
 * Extrai o ID oficial de 11 caracteres de URLs de vídeos normais do YouTube ou de um ID direto.
 * URLs de Shorts (/shorts/...) são explicitamente recusadas.
 * Não realiza extração de streams nem contorna restrições da plataforma.
 */
export function extractYouTubeVideoId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;

  if (VIDEO_ID_REGEX.test(input)) {
    return input;
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    try {
      parsed = new URL(`https://${input}`);
    } catch {
      return null;
    }
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    return null;
  }

  if (isYouTubeShortsUrl(parsed.toString())) {
    return null;
  }

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_REGEX.test(seg) ? seg : null;
  }

  const vParam = parsed.searchParams.get('v');
  if (vParam && VIDEO_ID_REGEX.test(vParam)) {
    return vParam;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (
    segments.length >= 2 &&
    (segments[0] === 'embed' ||
      segments[0] === 'live' ||
      segments[0] === 'v')
  ) {
    const candidate = segments[1] ?? '';
    return VIDEO_ID_REGEX.test(candidate) ? candidate : null;
  }

  return null;
}

export function buildOfficialYouTubeWatchUrl(
  videoId: string,
  listId?: string | null,
  listIndex?: number | null,
): string {
  const clean = videoId.trim();
  if (!VIDEO_ID_REGEX.test(clean)) {
    throw new Error('ID de vídeo do YouTube inválido.');
  }
  let url = `https://www.youtube.com/watch?v=${clean}`;
  const cleanList = listId?.trim() ?? '';
  if (cleanList && /^[A-Za-z0-9_-]{2,64}$/.test(cleanList)) {
    url += `&list=${encodeURIComponent(cleanList)}`;
    if (typeof listIndex === 'number' && Number.isInteger(listIndex) && listIndex >= 1 && listIndex <= 10000) {
      url += `&index=${listIndex}`;
    }
  }
  return url;
}

export function buildYouTubeThumbnailUrl(videoId: string): string {
  const clean = videoId.trim();
  if (!VIDEO_ID_REGEX.test(clean)) {
    return '';
  }
  return `https://i.ytimg.com/vi/${clean}/hqdefault.jpg`;
}

export function extractYouTubeListId(rawInput: string): string | null {
  const input = rawInput.trim();
  if (!input) return null;
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    try {
      parsed = new URL('https://' + input);
    } catch {
      return null;
    }
  }
  const listParam = parsed.searchParams.get('list')?.trim() ?? '';
  return listParam && /^[A-Za-z0-9_-]{2,64}$/.test(listParam) ? listParam : null;
}

export function extractYouTubeListIndex(rawInput: string): number | null {
  const input = rawInput.trim();
  if (!input) return null;
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    try {
      parsed = new URL('https://' + input);
    } catch {
      return null;
    }
  }
  const idxRaw = parsed.searchParams.get('index')?.trim() ?? '';
  if (!/^\d{1,5}$/.test(idxRaw)) return null;
  const idx = Number.parseInt(idxRaw, 10);
  return Number.isInteger(idx) && idx >= 1 && idx <= 10000 ? idx : null;
}

export function buildSelectedVideoFromUrlOrId(
  rawInput: string,
  title?: string | null,
  listIdOverride?: string | null,
  listIndexOverride?: number | null,
): YouTubeSelectedVideo | null {
  const videoId = extractYouTubeVideoId(rawInput);
  const cleanOverrideList = listIdOverride?.trim() ?? '';
  const validOverrideList =
    cleanOverrideList && /^[A-Za-z0-9_-]{2,64}$/.test(cleanOverrideList)
      ? cleanOverrideList
      : null;
  const listId = validOverrideList || extractYouTubeListId(rawInput);
  const validOverrideIdx =
    typeof listIndexOverride === 'number' &&
    Number.isInteger(listIndexOverride) &&
    listIndexOverride >= 1 &&
    listIndexOverride <= 10000
      ? listIndexOverride
      : null;
  const listIndex = validOverrideIdx ?? extractYouTubeListIndex(rawInput);
  if (!videoId && !listId) return null;
  const effectiveVideoId = videoId || '';
  const cleanedTitle = title?.trim() ? title.trim().slice(0, 180) : null;
  const resolvedUrl = effectiveVideoId
    ? buildOfficialYouTubeWatchUrl(effectiveVideoId, listId, listIndex)
    : listId
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`
      : rawInput.trim();
  return {
    videoId: effectiveVideoId,
    videoUrl: resolvedUrl,
    title: cleanedTitle,
    listId: listId || undefined,
    listIndex: listIndex ?? undefined,
  };
}

/**
 * Identifica URLs oficiais de autenticação Google para redirecionamento ao
 * navegador do sistema / Custom Tabs, em conformidade com as políticas OAuth.
 */
export function isGoogleAuthUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (GOOGLE_AUTH_HOSTS.has(host)) return true;
    if (host.endsWith('.youtube.com') && parsed.pathname.startsWith('/signin')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export const YOUTUBE_H_APP_HOST = 'br.familia.he';
export const YOUTUBE_PLAYER_PAGE_PATH = '/youtube-player.html';
export const YOUTUBE_REFERRER_POLICY = 'strict-origin-when-cross-origin';

const EMBED_HOST_REGEX = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
const ALLOWED_EMBED_SUBFRAME_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'www.youtube-nocookie.com',
  'youtube-nocookie.com',
  'consent.youtube.com',
  'consent.google.com',
  'accounts.youtube.com',
  'accounts.google.com',
]);

export function resolveYouTubeEmbedAppHost(packageName?: string | null): string {
  const candidate = (packageName ?? '').trim().toLowerCase();
  if (
    !candidate ||
    !candidate.includes('.') ||
    !EMBED_HOST_REGEX.test(candidate) ||
    candidate.includes('youtube') ||
    candidate.includes('youtu.be') ||
    candidate === 'localhost' ||
    candidate.endsWith('.localhost') ||
    candidate === 'br.familia.e'
  ) {
    return YOUTUBE_H_APP_HOST;
  }
  return candidate;
}

export function buildYouTubeEmbedOrigin(packageName?: string | null): string {
  return `https://${resolveYouTubeEmbedAppHost(packageName)}`;
}

export function buildYouTubeEmbedReferer(packageName?: string | null): string {
  return `${buildYouTubeEmbedOrigin(packageName)}/`;
}

export function buildYouTubePlayerPageUrl(packageName?: string | null): string {
  return `${buildYouTubeEmbedOrigin(packageName)}${YOUTUBE_PLAYER_PAGE_PATH}`;
}

export function buildYouTubeOfficialEmbedUrl(
  videoId: string,
  packageName?: string | null,
): string {
  const clean = videoId.trim();
  if (!VIDEO_ID_REGEX.test(clean)) {
    throw new Error('ID de vídeo do YouTube inválido.');
  }
  const origin = encodeURIComponent(buildYouTubeEmbedOrigin(packageName));
  const referrer = encodeURIComponent(buildYouTubeEmbedReferer(packageName));
  return (
    `https://www.youtube.com/embed/${clean}` +
    `?enablejsapi=1&autoplay=0&controls=1&playsinline=1&rel=0&modestbranding=1&fs=0` +
    `&origin=${origin}&widget_referrer=${referrer}`
  );
}

export function isAllowedYouTubePlayerNavigation(params: {
  scheme?: string | null;
  host?: string | null;
  path?: string | null;
  isForMainFrame: boolean;
  packageName?: string | null;
}): boolean {
  const scheme = (params.scheme ?? '').trim().toLowerCase();
  const host = (params.host ?? '').trim().toLowerCase();
  const path = params.path ?? '';
  if (scheme !== 'https') return false;
  if (params.isForMainFrame) {
    return (
      host === resolveYouTubeEmbedAppHost(params.packageName) &&
      path === YOUTUBE_PLAYER_PAGE_PATH
    );
  }
  return ALLOWED_EMBED_SUBFRAME_HOSTS.has(host);
}

export function isOfficialYouTubeHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function generateUniqueYouTubeId(prefix: 'yt_req' | 'yt_ses'): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${ts}_${rand}`;
}

export function shouldExpireYouTubeAuth(params: {
  status: YouTubeSignalStatus;
  expiresAtMs: number | null | undefined;
  nowMs: number;
}): boolean {
  if (params.status !== 'waiting_auth') return false;
  if (typeof params.expiresAtMs !== 'number' || !Number.isFinite(params.expiresAtMs)) {
    return false;
  }
  return params.nowMs >= params.expiresAtMs;
}

export function computeExpectedPositionSec(params: {
  positionSec: number;
  refTimeMs: number;
  isPlaying: boolean;
  playbackRate?: number;
  nowMs: number;
}): number {
  const base = Number.isFinite(params.positionSec) ? Math.max(0, params.positionSec) : 0;
  if (!params.isPlaying) return base;
  const rate =
    typeof params.playbackRate === 'number' &&
    Number.isFinite(params.playbackRate) &&
    params.playbackRate >= 0.25 &&
    params.playbackRate <= 2
      ? params.playbackRate
      : 1;
  const elapsedSec = Math.max(0, (params.nowMs - params.refTimeMs) / 1000);
  return base + elapsedSec * rate;
}

export function shouldSeekForDrift(
  localPosSec: number,
  expectedPosSec: number,
  thresholdSec = YOUTUBE_DRIFT_THRESHOLD_SEC,
): boolean {
  if (!Number.isFinite(localPosSec) || !Number.isFinite(expectedPosSec)) return false;
  return Math.abs(localPosSec - expectedPosSec) > thresholdSec;
}

/**
 * Impede loops de comandos, respostas antigas (requestId/sessionId diferentes)
 * e atualizações duplicadas ou fora de ordem (actionSeq <= lastAppliedSeq).
 */
export function evaluateIncomingYouTubeSignal(params: {
  signal: YouTubeSignalDoc | null;
  myUid: string | null;
  activeRequestId: string | null;
  activeSessionId: string | null;
  lastAppliedSeq: number;
  lastAppliedKey: string | null;
}): {
  action: 'apply' | 'ignore_self' | 'ignore_stale_id' | 'ignore_duplicate' | 'incoming_auth_request';
  dedupeKey: string | null;
} {
  const { signal, myUid, activeRequestId, activeSessionId, lastAppliedSeq, lastAppliedKey } = params;
  if (!signal || !myUid) {
    return { action: 'ignore_duplicate', dedupeKey: null };
  }

  const dedupeKey = `${signal.requestId}|${signal.sessionId ?? ''}|${signal.actionSeq}|${signal.status}|${signal.originUid}`;

  if (signal.originUid === myUid) {
    return { action: 'ignore_self', dedupeKey };
  }

  if (dedupeKey === lastAppliedKey) {
    return { action: 'ignore_duplicate', dedupeKey };
  }

  // Novo pedido de autorização recebido por este dispositivo (ex.: lado E)
  if (signal.status === 'waiting_auth' && signal.toUid === myUid) {
    return { action: 'incoming_auth_request', dedupeKey };
  }

  // Se estamos aguardando/gerenciando uma solicitação específica, ignora respostas antigas
  if (activeRequestId && signal.requestId !== activeRequestId) {
    return { action: 'ignore_stale_id', dedupeKey };
  }

  if (
    activeSessionId &&
    signal.sessionId &&
    signal.sessionId !== activeSessionId &&
    signal.status !== 'ended' &&
    signal.status !== 'rejected' &&
    signal.status !== 'expired'
  ) {
    return { action: 'ignore_stale_id', dedupeKey };
  }

  // Sequência monotônica dentro do mesmo requestId
  if (
    activeRequestId &&
    signal.requestId === activeRequestId &&
    typeof signal.actionSeq === 'number' &&
    signal.actionSeq < lastAppliedSeq
  ) {
    return { action: 'ignore_duplicate', dedupeKey };
  }

  return { action: 'apply', dedupeKey };
}

export function getYouTubePhaseLabel(phase: YouTubeUiPhase, isMinimized = false): string {
  if (
    isMinimized &&
    (phase === 'playing' || phase === 'paused' || phase === 'syncing' || phase === 'preparing')
  ) {
    return 'Minimizado';
  }
  switch (phase) {
    case 'waiting_auth':
      return 'Aguardando autorização';
    case 'authorized':
      return 'Autorizado';
    case 'preparing':
      return 'Preparando reprodução';
    case 'playing':
      return 'Reproduzindo';
    case 'paused':
      return 'Pausado';
    case 'syncing':
      return 'Sincronizando';
    case 'minimized':
      return 'Minimizado';
    case 'ending':
      return 'Encerrando';
    case 'ended':
      return 'Encerrado';
    case 'rejected':
      return 'Recusado por E';
    case 'expired':
      return 'Expirado';
    case 'error':
      return 'Erro';
    default:
      return 'Pronto';
  }
}

export function formatYouTubeQualityLabel(quality: string | null | undefined): string {
  switch ((quality ?? '').toLowerCase()) {
    case 'highres':
      return 'Alta resolução';
    case 'hd1080':
      return '1080p HD';
    case 'hd720':
      return '720p HD';
    case 'large':
      return '480p';
    case 'medium':
      return '360p';
    case 'small':
      return '240p';
    case 'tiny':
      return '144p';
    default:
      return 'Qualidade automática (até 1080p)';
  }
}

export function mapYouTubeIFrameError(errorCode: number): {
  code: string;
  message: string;
} {
  switch (errorCode) {
    case 2:
      return {
        code: 'invalid_video_id',
        message: 'O identificador deste vídeo é inválido.',
      };
    case 5:
      return {
        code: 'html5_error',
        message: 'O player oficial do YouTube não conseguiu reproduzir este vídeo neste dispositivo.',
      };
    case 100:
      return {
        code: 'video_not_found',
        message: 'Vídeo não encontrado, privado ou removido no YouTube.',
      };
    case 101:
    case 150:
      return {
        code: 'embed_restricted',
        message:
          'O proprietário deste vídeo não permite reprodução incorporada pelo player oficial do YouTube.',
      };
    case 152:
      return {
        code: 'embedder_identity_denied',
        message:
          'O YouTube recusou a identidade do player incorporado (código 152 — embedder.identity.denied).',
      };
    case 153:
      return {
        code: 'embedder_identity_missing_referrer',
        message:
          'O YouTube não recebeu o cabeçalho Referer esperado do player (código 153 — embedder.identity.missing.referrer).',
      };
    default:
      return {
        code: `yt_err_${errorCode}`,
        message: 'Erro ao carregar o vídeo no player oficial do YouTube.',
      };
  }
}

export function formatPlaybackTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    const remMins = mins % 60;
    return `${hrs}:${String(remMins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function validateYouTubeSignalPayload(
  payload: YouTubeSignalPayload,
): { ok: true } | { ok: false; reason: string } {
  if (payload.type !== 'youtube_sync') {
    return { ok: false, reason: 'Tipo de sinal YouTube inválido.' };
  }
  if (!payload.requestId || payload.requestId.length > 128) {
    return { ok: false, reason: 'requestId ausente ou fora do limite.' };
  }
  if (payload.fromUid === payload.toUid) {
    return { ok: false, reason: 'Remetente e destinatário não podem ser iguais.' };
  }
  if (payload.videoId && !VIDEO_ID_REGEX.test(payload.videoId)) {
    return { ok: false, reason: 'ID de vídeo do YouTube inválido.' };
  }
  if (payload.videoUrl && payload.videoUrl.length > 256) {
    return { ok: false, reason: 'Endereço do vídeo acima do limite permitido.' };
  }
  if (payload.videoTitle && payload.videoTitle.length > 200) {
    return { ok: false, reason: 'Título do vídeo acima do limite permitido.' };
  }
  if (
    !Number.isFinite(payload.positionSec) ||
    payload.positionSec < 0 ||
    payload.positionSec > 864_000
  ) {
    return { ok: false, reason: 'Posição de vídeo inválida.' };
  }
  if (
    !Number.isFinite(payload.playbackRate) ||
    payload.playbackRate < 0.25 ||
    payload.playbackRate > 2
  ) {
    return { ok: false, reason: 'Velocidade de reprodução inválida.' };
  }
  if (
    !Number.isFinite(payload.actionSeq) ||
    !Number.isInteger(payload.actionSeq) ||
    payload.actionSeq < 0 ||
    payload.actionSeq > MAX_ACTION_SEQ
  ) {
    return {
      ok: false,
      reason: `actionSeq fora do limite permitido (0..${MAX_ACTION_SEQ}).`,
    };
  }
  return { ok: true };
}

export interface MergedYouTubeSignalResult {
  effectiveSeq: number;
  merged: YouTubeSignalPayload;
  suppressedOverwrite: boolean;
  exhausted: boolean;
  resetForNewSession: boolean;
  reason: 'applied' | 'ignored_ended_overwrite' | 'action_seq_exhausted';
}

function toPayloadFromDoc(doc: YouTubeSignalDoc, actionSeq: number): YouTubeSignalPayload {
  return {
    type: 'youtube_sync',
    status: doc.status,
    fromUid: doc.fromUid,
    toUid: doc.toUid,
    originUid: doc.originUid,
    requestId: doc.requestId,
    sessionId: doc.sessionId ?? null,
    actionSeq,
    videoId: doc.videoId ?? null,
    videoUrl: doc.videoUrl ?? null,
    videoTitle: doc.videoTitle ?? null,
    promptText: doc.promptText ?? null,
    positionSec: doc.positionSec,
    playbackRate: doc.playbackRate,
    preferredQuality: doc.preferredQuality,
    hReady: Boolean(doc.hReady),
    eReady: Boolean(doc.eReady),
    hPlaying: Boolean(doc.hPlaying),
    ePlaying: Boolean(doc.ePlaying),
    errorCode: doc.errorCode ?? null,
    errorMessage: doc.errorMessage ?? null,
    expiresAtMs: doc.expiresAtMs ?? null,
    refTimeMs: doc.refTimeMs,
  };
}

const ACTIVE_SESSION_STATUSES = new Set<YouTubeSignalStatus>([
  'authorized',
  'preparing',
  'playing',
  'paused',
  'syncing',
  'minimized',
]);

/**
 * Calcula de forma pura o próximo estado para a transação Firestore em
 * `rooms/{roomCode}/signals/youtube`:
 * - Incremento estritamente monotônico de `actionSeq` dentro do mesmo `requestId`.
 * - Preserva `hReady`/`eReady` verdadeiros durante a mesma sessão (sem regressão `true -> false`).
 * - Preserva `sessionId` e metadados de vídeo quando uma atualização parcial traz `null`.
 * - Impede que uma escrita atrasada de `ending` sobrescreva um estado final `ended`.
 * - Reinicia as flags de prontidão apenas quando um novo `requestId` inicia uma nova sessão.
 */
export function mergeYouTubeSignalTransaction(params: {
  existing: YouTubeSignalDoc | null;
  incoming: YouTubeSignalPayload;
}): MergedYouTubeSignalResult {
  const { existing, incoming } = params;

  const incomingSeqRaw =
    typeof incoming.actionSeq === 'number' && Number.isFinite(incoming.actionSeq)
      ? Math.floor(incoming.actionSeq)
      : 0;

  if (incomingSeqRaw < 0 || incomingSeqRaw > MAX_ACTION_SEQ) {
    const safeExistingSeq =
      existing && typeof existing.actionSeq === 'number' && Number.isFinite(existing.actionSeq)
        ? Math.min(MAX_ACTION_SEQ, Math.max(0, Math.floor(existing.actionSeq)))
        : 0;
    return {
      effectiveSeq: safeExistingSeq,
      merged: existing
        ? toPayloadFromDoc(existing, safeExistingSeq)
        : { ...incoming, actionSeq: safeExistingSeq, positionSec: Math.max(0, incoming.positionSec) },
      suppressedOverwrite: true,
      exhausted: true,
      resetForNewSession: false,
      reason: 'action_seq_exhausted',
    };
  }

  const incomingSeq = incomingSeqRaw;

  if (!existing) {
    const firstSeq = Math.max(1, incomingSeq || 1);
    return {
      effectiveSeq: firstSeq,
      merged: {
        ...incoming,
        actionSeq: firstSeq,
        positionSec: Math.max(0, incoming.positionSec),
      },
      suppressedOverwrite: false,
      exhausted: false,
      resetForNewSession: false,
      reason: 'applied',
    };
  }

  const sameRequest = existing.requestId === incoming.requestId;
  const existingSeq =
    typeof existing.actionSeq === 'number' && Number.isFinite(existing.actionSeq)
      ? Math.max(0, Math.floor(existing.actionSeq))
      : 0;

  // Uma escrita atrasada de 'ending' nunca pode sobrescrever o estado terminal 'ended'
  if (sameRequest && existing.status === 'ended' && incoming.status === 'ending') {
    const safeSeq = Math.min(MAX_ACTION_SEQ, existingSeq);
    return {
      effectiveSeq: safeSeq,
      merged: toPayloadFromDoc(existing, safeSeq),
      suppressedOverwrite: true,
      exhausted: false,
      resetForNewSession: false,
      reason: 'ignored_ended_overwrite',
    };
  }

  // Política explícita e segura para MAX_ACTION_SEQ (idêntica entre H e E):
  // - Nunca grava acima de MAX_ACTION_SEQ (evita rejeição pelas regras Firestore).
  // - Nunca faz clamp silencioso no limite (evita colisão e perda de monotonicidade).
  // - Permite reinício explícito para 1 APENAS quando uma nova requestId (waiting_auth)
  //   inicia uma nova sessão após o esgotamento do contador da sessão anterior.
  const baseSeq = Math.max(existingSeq, incomingSeq);
  let effectiveSeq: number;
  let resetForNewSession = false;

  if (baseSeq < MAX_ACTION_SEQ) {
    effectiveSeq = baseSeq + 1;
  } else if (
    !sameRequest &&
    incoming.status === 'waiting_auth' &&
    incomingSeq < MAX_ACTION_SEQ
  ) {
    effectiveSeq = 1;
    resetForNewSession = true;
  } else {
    const safeSeq = Math.min(MAX_ACTION_SEQ, existingSeq);
    return {
      effectiveSeq: safeSeq,
      merged: toPayloadFromDoc(existing, safeSeq),
      suppressedOverwrite: true,
      exhausted: true,
      resetForNewSession: false,
      reason: 'action_seq_exhausted',
    };
  }

  // Novo requestId reinicia prontidão; mesmo requestId em sessão ativa preserva flags verdadeiras
  const preserveReadiness =
    sameRequest &&
    incoming.status !== 'waiting_auth' &&
    incoming.status !== 'idle' &&
    incoming.status !== 'ended' &&
    incoming.status !== 'ending' &&
    (ACTIVE_SESSION_STATUSES.has(existing.status) ||
      ACTIVE_SESSION_STATUSES.has(incoming.status));

  const mergedHReady = preserveReadiness
    ? Boolean(existing.hReady || incoming.hReady)
    : Boolean(incoming.hReady);
  const mergedEReady = preserveReadiness
    ? Boolean(existing.eReady || incoming.eReady)
    : Boolean(incoming.eReady);

  const mergedSessionId =
    sameRequest && incoming.status !== 'waiting_auth'
      ? incoming.sessionId ?? existing.sessionId ?? null
      : incoming.sessionId ?? null;

  const mergedVideoId = sameRequest ? incoming.videoId ?? existing.videoId ?? null : incoming.videoId ?? null;
  const mergedVideoUrl = sameRequest ? incoming.videoUrl ?? existing.videoUrl ?? null : incoming.videoUrl ?? null;
  const mergedVideoTitle = sameRequest
    ? incoming.videoTitle ?? existing.videoTitle ?? null
    : incoming.videoTitle ?? null;
  const mergedPromptText = sameRequest
    ? incoming.promptText ?? existing.promptText ?? null
    : incoming.promptText ?? null;

  return {
    effectiveSeq,
    merged: {
      ...incoming,
      actionSeq: effectiveSeq,
      sessionId: mergedSessionId,
      videoId: mergedVideoId,
      videoUrl: mergedVideoUrl,
      videoTitle: mergedVideoTitle,
      promptText: mergedPromptText,
      positionSec: Math.max(0, incoming.positionSec),
      hReady: mergedHReady,
      eReady: mergedEReady,
      hPlaying:
        sameRequest && incoming.status === 'preparing' && mergedHReady && mergedEReady
          ? Boolean(existing.hPlaying || incoming.hPlaying)
          : Boolean(incoming.hPlaying),
      ePlaying:
        sameRequest && incoming.status === 'preparing' && mergedHReady && mergedEReady
          ? Boolean(existing.ePlaying || incoming.ePlaying)
          : Boolean(incoming.ePlaying),
    },
    suppressedOverwrite: false,
    exhausted: false,
    resetForNewSession,
    reason: 'applied',
  };
}

export function shouldTimeoutPreparing(params: {
  phase: YouTubeUiPhase;
  preparingStartedAtMs: number | null;
  nowMs: number;
  timeoutMs?: number;
}): boolean {
  if (params.phase !== 'preparing') return false;
  if (
    typeof params.preparingStartedAtMs !== 'number' ||
    !Number.isFinite(params.preparingStartedAtMs)
  ) {
    return false;
  }
  const limit =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : YOUTUBE_READY_TIMEOUT_MS;
  return params.nowMs - params.preparingStartedAtMs >= limit;
}

export interface RemotePlaybackDecision {
  kind: 'none' | 'play' | 'pause' | 'seek';
  nextPhase: 'playing' | 'paused';
  nextIsPlaying: boolean;
  targetPositionSec: number;
  isHeartbeat: boolean;
  ignoredStaleOverLocalPause: boolean;
}

/**
 * Diferencia heartbeat periódico de um comando explícito de PLAY:
 * - Heartbeats (`status === 'syncing'`, ou `status === 'playing'` quando já está tocando)
 *   nunca disparam `playVideo()` novamente.
 * - Pausas locais recentes não são revertidas por heartbeat ou PLAY anterior/atrasado.
 * - Correções de drift (> `thresholdSec`) geram apenas `seek`, preservando o estado atual.
 */
export function decideRemotePlaybackCommand(params: {
  status: 'playing' | 'paused' | 'syncing';
  signalPositionSec: number;
  signalRefTimeMs: number;
  signalPlaybackRate: number;
  signalPeerPlaying: boolean;
  localPositionSec: number;
  localIsPlaying: boolean;
  lastLocalUserPauseAtMs: number;
  lastLocalSeekAtMs?: number;
  nowMs: number;
  driftThresholdSec?: number;
  localPauseGraceMs?: number;
  localSeekGraceMs?: number;
}): RemotePlaybackDecision {
  const {
    status,
    signalPositionSec,
    signalRefTimeMs,
    signalPlaybackRate,
    signalPeerPlaying,
    localPositionSec,
    localIsPlaying,
    lastLocalUserPauseAtMs,
    lastLocalSeekAtMs = 0,
    nowMs,
    driftThresholdSec = YOUTUBE_DRIFT_THRESHOLD_SEC,
    localPauseGraceMs = 2_000,
    localSeekGraceMs = 4_000,
  } = params;

  const isHeartbeat = status === 'syncing' || (status === 'playing' && localIsPlaying);
  const effectiveRemotePlaying = status === 'playing' ? true : status === 'paused' ? false : signalPeerPlaying;

  const expectedPos = computeExpectedPositionSec({
    positionSec: signalPositionSec,
    refTimeMs: signalRefTimeMs,
    isPlaying: effectiveRemotePlaying,
    playbackRate: signalPlaybackRate,
    nowMs,
  });

  const hasRecentLocalSeek =
    lastLocalSeekAtMs > 0 &&
    (signalRefTimeMs <= lastLocalSeekAtMs ||
      (nowMs - lastLocalSeekAtMs < localSeekGraceMs &&
        signalRefTimeMs <= lastLocalSeekAtMs + 1_500));

  const needsSeek =
    !hasRecentLocalSeek &&
    shouldSeekForDrift(localPositionSec, expectedPos, driftThresholdSec);

  // Pausa explícita recebida do outro dispositivo
  if (status === 'paused') {
    return {
      kind: localIsPlaying ? 'pause' : needsSeek ? 'seek' : 'none',
      nextPhase: 'paused',
      nextIsPlaying: false,
      targetPositionSec: expectedPos,
      isHeartbeat: false,
      ignoredStaleOverLocalPause: false,
    };
  }

  // Heartbeat ('syncing') nunca reativa reprodução pausada localmente nem chama playVideo()
  if (status === 'syncing') {
    if (!localIsPlaying) {
      return {
        kind: needsSeek ? 'seek' : 'none',
        nextPhase: 'paused',
        nextIsPlaying: false,
        targetPositionSec: expectedPos,
        isHeartbeat: true,
        ignoredStaleOverLocalPause: effectiveRemotePlaying,
      };
    }
    return {
      kind: needsSeek ? 'seek' : 'none',
      nextPhase: 'playing',
      nextIsPlaying: true,
      targetPositionSec: expectedPos,
      isHeartbeat: true,
      ignoredStaleOverLocalPause: false,
    };
  }

  // status === 'playing'
  // Se já estiver tocando localmente, trata como heartbeat: NUNCA reexecuta playVideo()
  if (localIsPlaying) {
    return {
      kind: needsSeek ? 'seek' : 'none',
      nextPhase: 'playing',
      nextIsPlaying: true,
      targetPositionSec: expectedPos,
      isHeartbeat: true,
      ignoredStaleOverLocalPause: false,
    };
  }

  // Se houve pausa local recente, ignora 'playing' antigo/atrasado que poderia engolir a pausa
  const hasRecentLocalPause =
    lastLocalUserPauseAtMs > 0 &&
    (signalRefTimeMs <= lastLocalUserPauseAtMs ||
      nowMs - lastLocalUserPauseAtMs < localPauseGraceMs && signalRefTimeMs <= lastLocalUserPauseAtMs + localPauseGraceMs);

  if (hasRecentLocalPause) {
    return {
      kind: 'none',
      nextPhase: 'paused',
      nextIsPlaying: false,
      targetPositionSec: localPositionSec,
      isHeartbeat: true,
      ignoredStaleOverLocalPause: true,
    };
  }

  return {
    kind: 'play',
    nextPhase: 'playing',
    nextIsPlaying: true,
    targetPositionSec: expectedPos,
    isHeartbeat: false,
    ignoredStaleOverLocalPause: false,
  };
}

/**
 * Calcula a posição compensada no handshake (`onReady`) para evitar salto para trás
 * caso o outro dispositivo já tenha iniciado a reprodução.
 */
export function resolveHandshakeStartPositionSec(params: {
  existingPositionSec: number;
  existingRefTimeMs: number;
  existingPlaybackRate?: number;
  peerAlreadyPlaying: boolean;
  nowMs: number;
}): number {
  const base = Number.isFinite(params.existingPositionSec)
    ? Math.max(0, params.existingPositionSec)
    : 0;
  if (!params.peerAlreadyPlaying) return base;
  return computeExpectedPositionSec({
    positionSec: base,
    refTimeMs: params.existingRefTimeMs,
    isPlaying: true,
    playbackRate: params.existingPlaybackRate ?? 1,
    nowMs: params.nowMs,
  });
}

