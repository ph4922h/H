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
