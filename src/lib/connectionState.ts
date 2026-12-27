import type { PairingRoomDoc, TelemetryDoc } from '../services/roomService';

export type PeerPresenceStatus =
  | 'nao_pareado'
  | 'aguardando_app_e'
  | 'sinal_recente'
  | 'sem_sinal_recente'
  | 'offline_local';

export interface PeerPresenceSummary {
  status: PeerPresenceStatus;
  label: string;
  detail: string;
  lastSignalAgeMs: number | null;
}

export const RECENT_TELEMETRY_WINDOW_MS = 2 * 60 * 1000;

function extractTimestampMs(ts?: { toMillis?: () => number } | null): number | null {
  if (!ts || typeof ts.toMillis !== 'function') return null;
  try {
    const ms = ts.toMillis();
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

export function formatRelativeAgePtBr(ageMs: number): string {
  const safeMs = Math.max(0, ageMs);
  const seconds = Math.floor(safeMs / 1000);
  if (seconds < 10) return 'agora';
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  return `há ${days}d`;
}

/**
 * Deriva um status honesto de conexão baseado exclusivamente em dados reais
 * do Firestore (sem simular presença ou inventar status online).
 */
export function derivePeerPresence(params: {
  isLocalOnline: boolean;
  room: Pick<PairingRoomDoc, 'status' | 'guestUid' | 'guestName'> | null;
  telemetry: Pick<TelemetryDoc, 'updatedAt'> | null;
  nowMs?: number;
}): PeerPresenceSummary {
  const { isLocalOnline, room, telemetry, nowMs = Date.now() } = params;

  if (!isLocalOnline) {
    return {
      status: 'offline_local',
      label: 'Sem internet neste aparelho',
      detail: 'A sincronização será retomada quando a conexão voltar.',
      lastSignalAgeMs: null,
    };
  }

  const isPaired = room?.status === 'paired' && Boolean(room.guestUid);
  if (!isPaired) {
    return {
      status: 'nao_pareado',
      label: 'Aguardando o app E',
      detail: 'Informe o código acima no aparelho E para vincular.',
      lastSignalAgeMs: null,
    };
  }

  const lastTelemetryMs = extractTimestampMs(telemetry?.updatedAt);
  if (lastTelemetryMs === null) {
    return {
      status: 'aguardando_app_e',
      label: 'Vínculo salvo · sem telemetria de E',
      detail:
        'A conta E entrou na sala, mas ainda não enviou bateria, localização ou sinal ativo.',
      lastSignalAgeMs: null,
    };
  }

  const ageMs = Math.max(0, nowMs - lastTelemetryMs);
  const relative = formatRelativeAgePtBr(ageMs);

  if (ageMs <= RECENT_TELEMETRY_WINDOW_MS) {
    return {
      status: 'sinal_recente',
      label: `Sinal de E ${relative}`,
      detail: 'O aparelho E enviou telemetria recentemente pelo Firestore.',
      lastSignalAgeMs: ageMs,
    };
  }

  return {
    status: 'sem_sinal_recente',
    label: `Último sinal ${relative}`,
    detail: 'O aparelho E pode estar offline, com tela fechada ou sem envio ativo.',
    lastSignalAgeMs: ageMs,
  };
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const LOCATION_FRESH_WINDOW_MS = 5 * 60 * 1000;

export type LocationStatusKind =
  | 'current'
  | 'stale'
  | 'sharing_disabled'
  | 'unavailable'
  | 'unpaired';

export interface LocationStatusSummary {
  kind: LocationStatusKind;
  label: string;
  detail: string;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  ageMs: number | null;
  updatedAt: TelemetryDoc['locationUpdatedAt'];
}

/**
 * Valida privacidade (locationSharing) e frescor temporal real da localização enviada por E.
 * Nunca exibe coordenadas antigas como se fossem atuais e nunca expõe coordenadas quando desativado.
 */
export function evaluateLocationStatus(params: {
  isPaired: boolean;
  telemetry: Pick<
    TelemetryDoc,
    'lat' | 'lng' | 'accuracyMeters' | 'locationSharing' | 'locationUpdatedAt' | 'updatedAt'
  > | null;
  nowMs?: number;
}): LocationStatusSummary {
  const { isPaired, telemetry, nowMs = Date.now() } = params;

  if (!isPaired) {
    return {
      kind: 'unpaired',
      label: 'Aparelho E não conectado',
      detail: 'Conecte o aplicativo E com o código de pareamento para visualizar a localização.',
      lat: null,
      lng: null,
      accuracyMeters: null,
      ageMs: null,
      updatedAt: null,
    };
  }

  if (!telemetry || !telemetry.locationSharing) {
    return {
      kind: 'sharing_disabled',
      label: 'Compartilhamento desativado',
      detail: 'A localização só aparece quando o aparelho E autoriza e ativa o envio no Android.',
      lat: null,
      lng: null,
      accuracyMeters: null,
      ageMs: null,
      updatedAt: null,
    };
  }

  const hasValidCoords =
    typeof telemetry.lat === 'number' &&
    Number.isFinite(telemetry.lat) &&
    telemetry.lat >= -90 &&
    telemetry.lat <= 90 &&
    typeof telemetry.lng === 'number' &&
    Number.isFinite(telemetry.lng) &&
    telemetry.lng >= -180 &&
    telemetry.lng <= 180;

  if (!hasValidCoords) {
    return {
      kind: 'unavailable',
      label: 'Localização indisponível no momento',
      detail: 'O compartilhamento está ativo, mas o aparelho E ainda não enviou coordenadas GPS válidas.',
      lat: null,
      lng: null,
      accuracyMeters: null,
      ageMs: null,
      updatedAt: telemetry.locationUpdatedAt ?? telemetry.updatedAt ?? null,
    };
  }

  const accuracy =
    typeof telemetry.accuracyMeters === 'number' &&
    Number.isFinite(telemetry.accuracyMeters) &&
    telemetry.accuracyMeters >= 0
      ? telemetry.accuracyMeters
      : null;

  const ts = telemetry.locationUpdatedAt ?? telemetry.updatedAt ?? null;
  const updatedMs = extractTimestampMs(ts);

  if (updatedMs === null) {
    return {
      kind: 'stale',
      label: 'Localização sem horário confirmado',
      detail: 'Coordenadas recebidas sem confirmação recente de horário do GPS em E.',
      lat: telemetry.lat,
      lng: telemetry.lng,
      accuracyMeters: accuracy,
      ageMs: null,
      updatedAt: ts,
    };
  }

  const ageMs = Math.max(0, nowMs - updatedMs);
  const relative = formatRelativeAgePtBr(ageMs);

  if (ageMs <= LOCATION_FRESH_WINDOW_MS) {
    return {
      kind: 'current',
      label: `Atualizada ${relative}`,
      detail: 'Localização recente enviada pelo aparelho E.',
      lat: telemetry.lat,
      lng: telemetry.lng,
      accuracyMeters: accuracy,
      ageMs,
      updatedAt: ts,
    };
  }

  return {
    kind: 'stale',
    label: `Localização desatualizada (${relative})`,
    detail: 'O último ponto GPS de E tem mais de 5 minutos e pode não refletir a posição atual.',
    lat: telemetry.lat,
    lng: telemetry.lng,
    accuracyMeters: accuracy,
    ageMs,
    updatedAt: ts,
  };
}

/**
 * Formata latitude e longitude reais para área de transferência sem arredondamentos desnecessários.
 */
export function formatRawCoordinatesForCopy(lat: number, lng: number): string {
  return `${lat}, ${lng}`;
}

/**
 * Compara duas leituras de telemetria para identificar se houve atualização real de localização.
 * Nunca trata a mesma coordenada/carimbo de data em cache como uma nova leitura.
 */
export function hasNewerLocationReading(
  prev: Pick<TelemetryDoc, 'lat' | 'lng' | 'accuracyMeters' | 'locationUpdatedAt' | 'updatedAt'> | null,
  next: Pick<TelemetryDoc, 'lat' | 'lng' | 'accuracyMeters' | 'locationUpdatedAt' | 'updatedAt'> | null,
): boolean {
  if (!next || typeof next.lat !== 'number' || typeof next.lng !== 'number') {
    return false;
  }
  if (!prev || typeof prev.lat !== 'number' || typeof prev.lng !== 'number') {
    return true;
  }
  const prevMs = extractTimestampMs(prev.locationUpdatedAt ?? prev.updatedAt ?? null);
  const nextMs = extractTimestampMs(next.locationUpdatedAt ?? next.updatedAt ?? null);
  if (nextMs !== null && prevMs !== null) {
    if (nextMs > prevMs) return true;
    if (nextMs < prevMs) return false;
  } else if (nextMs !== null && prevMs === null) {
    return true;
  }
  return (
    next.lat !== prev.lat ||
    next.lng !== prev.lng ||
    (next.accuracyMeters ?? null) !== (prev.accuracyMeters ?? null)
  );
}

export const LOCK_STATE_FRESH_WINDOW_MS = 2 * 60 * 1000;
export const LOCK_STATE_MAX_FUTURE_SKEW_MS = 30 * 1000;

export type DeviceLockStatusKind =
  | 'unpaired'
  | 'unknown'
  | 'stale'
  | 'locked'
  | 'unlocked';

export type DeviceLockStatusSource = 'telemetry' | 'datachannel' | null;

export interface LiveDeviceLockReading {
  locked: boolean;
  screenOn: boolean;
  updatedAtMs: number;
  receivedAtMs?: number;
}

export interface DeviceLockStatusSummary {
  kind: DeviceLockStatusKind;
  label: string;
  detail: string;
  canRequestMedia: boolean;
  ageMs: number | null;
  source?: DeviceLockStatusSource;
  expiresAtMs?: number | null;
}

function isReasonableTimestampMs(tsMs: number, nowMs: number): boolean {
  if (!Number.isFinite(tsMs) || tsMs <= 0) return false;
  return tsMs - nowMs <= LOCK_STATE_MAX_FUTURE_SKEW_MS;
}

/**
 * Avalia o estado de bloqueio/tela do dispositivo E de forma honesta e conservadora.
 * - Prioriza serverTimestamp() do Firestore para leituras persistidas.
 * - Usa receivedAtMs local para leituras recebidas ao vivo via RTCDataChannel,
 *   impedindo que relógios adiantados ou atrasados no aparelho E distorçam a validade.
 * - Rejeita timestamps ausentes, inválidos ou adiantados além da tolerância de skew.
 * - Só libera solicitações de tela, câmera e áudio quando há confirmação recente de desbloqueio.
 */
export function evaluateDeviceLockStatus(params: {
  isPaired: boolean;
  telemetry: Pick<
    TelemetryDoc,
    'deviceLocked' | 'screenOn' | 'lockStateUpdatedAt'
  > | null;
  liveLockState?: LiveDeviceLockReading | null;
  nowMs?: number;
}): DeviceLockStatusSummary {
  const { isPaired, telemetry, liveLockState = null, nowMs = Date.now() } = params;

  if (!isPaired) {
    return {
      kind: 'unpaired',
      label: 'Aparelho E não conectado',
      detail: 'Conecte o aplicativo E para verificar se está desbloqueado.',
      canRequestMedia: false,
      ageMs: null,
      source: null,
      expiresAtMs: null,
    };
  }

  let candidateLocked: boolean | null = null;
  let candidateScreenOn: boolean | null = null;
  let candidateFreshnessMs: number | null = null;
  let candidateSource: DeviceLockStatusSource = null;

  const hasTelemetryLock =
    telemetry &&
    typeof telemetry.deviceLocked === 'boolean' &&
    typeof telemetry.screenOn === 'boolean';
  const rawTelemetryMs = hasTelemetryLock
    ? extractTimestampMs(telemetry.lockStateUpdatedAt ?? null)
    : null;
  const telemetryMs =
    rawTelemetryMs !== null && isReasonableTimestampMs(rawTelemetryMs, nowMs)
      ? rawTelemetryMs
      : null;

  if (hasTelemetryLock && telemetryMs !== null) {
    candidateLocked = telemetry.deviceLocked!;
    candidateScreenOn = telemetry.screenOn!;
    candidateFreshnessMs = telemetryMs;
    candidateSource = 'telemetry';
  }

  if (
    liveLockState &&
    typeof liveLockState.locked === 'boolean' &&
    typeof liveLockState.screenOn === 'boolean' &&
    Number.isFinite(liveLockState.updatedAtMs) &&
    liveLockState.updatedAtMs > 0
  ) {
    const hasValidReceivedAt =
      typeof liveLockState.receivedAtMs === 'number' &&
      Number.isFinite(liveLockState.receivedAtMs) &&
      liveLockState.receivedAtMs > 0;
    const liveFreshnessMs = hasValidReceivedAt
      ? liveLockState.receivedAtMs!
      : liveLockState.updatedAtMs;

    if (isReasonableTimestampMs(liveFreshnessMs, nowMs)) {
      if (candidateFreshnessMs === null || liveFreshnessMs >= candidateFreshnessMs) {
        candidateLocked = liveLockState.locked;
        candidateScreenOn = liveLockState.screenOn;
        candidateFreshnessMs = liveFreshnessMs;
        candidateSource = 'datachannel';
      }
    }
  }

  if (
    candidateLocked === null ||
    candidateScreenOn === null ||
    candidateFreshnessMs === null
  ) {
    return {
      kind: 'unknown',
      label: 'Estado de bloqueio de E desconhecido',
      detail: 'Aguardando confirmação recente de tela ligada e desbloqueio enviada pelo app E.',
      canRequestMedia: false,
      ageMs: null,
      source: null,
      expiresAtMs: null,
    };
  }

  const ageMs = Math.max(0, nowMs - candidateFreshnessMs);
  if (ageMs > LOCK_STATE_FRESH_WINDOW_MS) {
    return {
      kind: 'stale',
      label: 'Estado de bloqueio de E desatualizado',
      detail: `Última confirmação recebida ${formatRelativeAgePtBr(ageMs)}. Aguardando nova leitura de E.`,
      canRequestMedia: false,
      ageMs,
      source: candidateSource,
      expiresAtMs: null,
    };
  }

  const expiresAtMs = candidateFreshnessMs + LOCK_STATE_FRESH_WINDOW_MS;

  if (candidateLocked || !candidateScreenOn) {
    return {
      kind: 'locked',
      label: 'Aparelho E bloqueado',
      detail: 'Solicitações de tela, câmera e áudio ficam bloqueadas enquanto E estiver bloqueado ou com a tela apagada.',
      canRequestMedia: false,
      ageMs,
      source: candidateSource,
      expiresAtMs,
    };
  }

  return {
    kind: 'unlocked',
    label: 'Aparelho E desbloqueado',
    detail: 'Tela ligada e desbloqueio confirmados recentemente por E.',
    canRequestMedia: true,
    ageMs,
    source: candidateSource,
    expiresAtMs,
  };
}

export function canRequestRemoteMediaFromE(status: DeviceLockStatusSummary): boolean {
  return status.kind === 'unlocked' && status.canRequestMedia;
}
