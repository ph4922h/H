import type { DeviceLockStatusKind } from './connectionState';

export const LOCK_RECOVERY_BACKOFF_MS = [15_000, 30_000, 60_000, 120_000] as const;
export const LOCK_RECOVERY_MAX_ATTEMPTS = LOCK_RECOVERY_BACKOFF_MS.length;
export const LOCK_RECOVERY_TIMEOUT_MS = 10_000;
export const LOCK_RECOVERY_MAX_LOGS = 40;

export type LockRecoveryEventType =
  | 'stale_detected'
  | 'request_started'
  | 'server_read_sent'
  | 'datachannel_probe_sent'
  | 'reading_confirmed_fresh'
  | 'reading_still_stale'
  | 'request_timeout'
  | 'request_failed'
  | 'retry_scheduled'
  | 'max_attempts_reached';

export type LockRecoveryTrigger =
  | 'stale_detected'
  | 'foreground_return'
  | 'network_reconnect'
  | 'retry_timer'
  | 'manual_transmission_click';

export interface LockRecoveryLogEntry {
  atMs: number;
  event: LockRecoveryEventType;
  trigger?: LockRecoveryTrigger;
  attempt: number;
  maxAttempts: number;
  lockKind: DeviceLockStatusKind;
  ageMs: number | null;
  backoffMs?: number;
  channelProbeSent?: boolean;
  detail?: string;
}

export interface LockRecoveryDecisionInput {
  isPaired: boolean;
  isLocalOnline: boolean;
  isAppForeground: boolean;
  lockKind: DeviceLockStatusKind;
  inFlight: boolean;
  attemptsUsed: number;
  trigger: LockRecoveryTrigger;
  maxAttempts?: number;
}

export type LockRecoveryDecision =
  | { action: 'skip'; reason: string }
  | { action: 'reset'; reason: string }
  | { action: 'exhausted'; reason: string }
  | { action: 'request'; nextAttempt: number; trigger: LockRecoveryTrigger };

/**
 * Avalia se o status atual exige recuperação automática (exibe "?").
 */
export function isLockStatusNeedingRecovery(kind: DeviceLockStatusKind): boolean {
  return kind === 'stale' || kind === 'unknown';
}

/**
 * Calcula o intervalo de backoff exponencial controlado para uma tentativa (1-indexada).
 */
export function getLockRecoveryBackoffMs(attemptNumber: number): number {
  const safeIndex = Math.max(
    0,
    Math.min(LOCK_RECOVERY_BACKOFF_MS.length - 1, Math.floor(attemptNumber) - 1),
  );
  return LOCK_RECOVERY_BACKOFF_MS[safeIndex];
}

/**
 * Determina de forma pura e determinística a próxima ação da máquina de estados
 * de recuperação automática do status "?", protegendo bateria e cota do Firestore.
 */
export function decideLockRecoveryAction(
  input: LockRecoveryDecisionInput,
): LockRecoveryDecision {
  const maxAttempts = input.maxAttempts ?? LOCK_RECOVERY_MAX_ATTEMPTS;

  if (!input.isPaired) {
    return { action: 'reset', reason: 'unpaired' };
  }
  if (!isLockStatusNeedingRecovery(input.lockKind)) {
    return { action: 'reset', reason: 'confirmed_fresh' };
  }
  if (!input.isLocalOnline) {
    return { action: 'skip', reason: 'offline' };
  }
  if (!input.isAppForeground) {
    return { action: 'skip', reason: 'background' };
  }
  if (input.inFlight) {
    return { action: 'skip', reason: 'in_flight' };
  }
  if (input.attemptsUsed >= maxAttempts) {
    return { action: 'exhausted', reason: 'max_attempts_reached' };
  }
  return {
    action: 'request',
    nextAttempt: input.attemptsUsed + 1,
    trigger: input.trigger,
  };
}

/**
 * Cria um registro estruturado de diagnóstico para rastrear o ciclo de recuperação.
 */
export function formatLockRecoveryLogEntry(entry: LockRecoveryLogEntry): string {
  const parts: string[] = [
    entry.event,
    `kind=${entry.lockKind}`,
    `attempt=${entry.attempt}/${entry.maxAttempts}`,
  ];
  if (entry.trigger) parts.push(`trigger=${entry.trigger}`);
  if (typeof entry.ageMs === 'number' && Number.isFinite(entry.ageMs)) {
    parts.push(`ageMs=${Math.round(entry.ageMs)}`);
  }
  if (typeof entry.backoffMs === 'number' && Number.isFinite(entry.backoffMs)) {
    parts.push(`backoffMs=${Math.round(entry.backoffMs)}`);
  }
  if (typeof entry.channelProbeSent === 'boolean') {
    parts.push(`dcProbe=${String(entry.channelProbeSent)}`);
  }
  if (entry.detail) {
    parts.push(`detail=${entry.detail}`);
  }
  return `[HE][LockRecovery] ${parts.join(' ')}`;
}

/**
 * Mantém um buffer circular compacto de logs de diagnóstico sem crescer indefinidamente.
 */
export function appendLockRecoveryLog(
  logs: readonly LockRecoveryLogEntry[],
  entry: LockRecoveryLogEntry,
  maxEntries: number = LOCK_RECOVERY_MAX_LOGS,
): LockRecoveryLogEntry[] {
  const next = [...logs, entry];
  if (next.length <= maxEntries) return next;
  return next.slice(next.length - maxEntries);
}

/**
 * Executa uma Promise com limite de tempo explícito, evitando requisições presas.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutLabel: string = 'lock_recovery_timeout',
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error(timeoutLabel);
      err.name = 'TimeoutError';
      reject(err);
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
