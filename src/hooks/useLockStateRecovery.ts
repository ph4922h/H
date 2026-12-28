import { useCallback, useEffect, useRef, useState } from 'react';
import {
  evaluateDeviceLockStatus,
  type DeviceLockStatusKind,
  type LiveDeviceLockReading,
} from '../lib/connectionState';
import {
  LOCK_RECOVERY_MAX_ATTEMPTS,
  LOCK_RECOVERY_TIMEOUT_MS,
  appendLockRecoveryLog,
  decideLockRecoveryAction,
  formatLockRecoveryLogEntry,
  getLockRecoveryBackoffMs,
  isLockStatusNeedingRecovery,
  withTimeout,
  type LockRecoveryEventType,
  type LockRecoveryLogEntry,
  type LockRecoveryTrigger,
} from '../lib/lockStateRecovery';
import {
  fetchTelemetryFromServer,
  type TelemetryDoc,
} from '../services/roomService';

interface UseLockStateRecoveryParams {
  roomCode: string | null;
  isPaired: boolean;
  isLocalOnline: boolean;
  isAppForeground: boolean;
  lockKind: DeviceLockStatusKind;
  lockAgeMs: number | null;
  liveLockState: LiveDeviceLockReading | null;
  onTelemetryFetched: (telemetry: TelemetryDoc | null) => void;
  onProbeDataChannel?: () => boolean;
}

export interface LockStateRecoveryState {
  isRecovering: boolean;
  attemptsUsed: number;
  lastEvent: LockRecoveryEventType | null;
  logs: LockRecoveryLogEntry[];
  triggerNow: (trigger?: LockRecoveryTrigger) => void;
}

/**
 * Detecta automaticamente quando o indicador de bloqueio entra em "?" (stale/unknown)
 * e busca nova leitura real do servidor Firestore (sem cache) + probe opcional no
 * DataChannel P2P, usando backoff exponencial, trava de concorrência e disparo imediato
 * no retorno do app ou reconexão de rede.
 *
 * Nunca avança ou simula timestamps: o "?" só sai quando o aparelho E confirma
 * uma leitura real dentro da janela de frescor.
 */
export function useLockStateRecovery({
  roomCode,
  isPaired,
  isLocalOnline,
  isAppForeground,
  lockKind,
  lockAgeMs,
  liveLockState,
  onTelemetryFetched,
  onProbeDataChannel,
}: UseLockStateRecoveryParams): LockStateRecoveryState {
  const [isRecovering, setIsRecovering] = useState(false);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [lastEvent, setLastEvent] = useState<LockRecoveryEventType | null>(null);
  const [logs, setLogs] = useState<LockRecoveryLogEntry[]>([]);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const attemptsRef = useRef(0);
  const episodeActiveRef = useRef(false);
  const prevLockKindRef = useRef<DeviceLockStatusKind>(lockKind);
  const prevOnlineRef = useRef<boolean>(isLocalOnline);
  const prevForegroundRef = useRef<boolean>(isAppForeground);

  const roomCodeRef = useRef(roomCode);
  const isPairedRef = useRef(isPaired);
  const isLocalOnlineRef = useRef(isLocalOnline);
  const isAppForegroundRef = useRef(isAppForeground);
  const lockKindRef = useRef(lockKind);
  const lockAgeMsRef = useRef(lockAgeMs);
  const liveLockStateRef = useRef(liveLockState);
  const onTelemetryFetchedRef = useRef(onTelemetryFetched);
  const onProbeDataChannelRef = useRef(onProbeDataChannel);

  roomCodeRef.current = roomCode;
  isPairedRef.current = isPaired;
  isLocalOnlineRef.current = isLocalOnline;
  isAppForegroundRef.current = isAppForeground;
  lockKindRef.current = lockKind;
  lockAgeMsRef.current = lockAgeMs;
  liveLockStateRef.current = liveLockState;
  onTelemetryFetchedRef.current = onTelemetryFetched;
  onProbeDataChannelRef.current = onProbeDataChannel;

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const recordLog = useCallback(
    (
      event: LockRecoveryEventType,
      extra?: Partial<Omit<LockRecoveryLogEntry, 'atMs' | 'event' | 'maxAttempts'>>,
    ) => {
      const entry: LockRecoveryLogEntry = {
        atMs: Date.now(),
        event,
        trigger: extra?.trigger,
        attempt: extra?.attempt ?? attemptsRef.current,
        maxAttempts: LOCK_RECOVERY_MAX_ATTEMPTS,
        lockKind: extra?.lockKind ?? lockKindRef.current,
        ageMs: extra?.ageMs !== undefined ? extra.ageMs : lockAgeMsRef.current,
        backoffMs: extra?.backoffMs,
        channelProbeSent: extra?.channelProbeSent,
        detail: extra?.detail,
      };
      console.info(formatLockRecoveryLogEntry(entry));
      if (mountedRef.current) {
        setLastEvent(event);
        setLogs((prev) => appendLockRecoveryLog(prev, entry));
      }
    },
    [],
  );

  const runRecoveryAttempt = useCallback(
    async (trigger: LockRecoveryTrigger) => {
      const activeRoom = roomCodeRef.current;
      if (!activeRoom) return;

      const decision = decideLockRecoveryAction({
        isPaired: isPairedRef.current,
        isLocalOnline: isLocalOnlineRef.current,
        isAppForeground: isAppForegroundRef.current,
        lockKind: lockKindRef.current,
        inFlight: inFlightRef.current,
        attemptsUsed: attemptsRef.current,
        trigger,
      });

      if (decision.action === 'reset') {
        clearRetryTimer();
        attemptsRef.current = 0;
        episodeActiveRef.current = false;
        if (mountedRef.current) {
          setAttemptsUsed(0);
          setIsRecovering(false);
        }
        return;
      }

      if (decision.action === 'exhausted') {
        clearRetryTimer();
        recordLog('max_attempts_reached', {
          trigger,
          attempt: attemptsRef.current,
          detail: 'aguardando_proximo_retorno_ou_reconexao',
        });
        return;
      }

      if (decision.action !== 'request') {
        return;
      }

      clearRetryTimer();
      inFlightRef.current = true;
      attemptsRef.current = decision.nextAttempt;
      if (mountedRef.current) {
        setAttemptsUsed(decision.nextAttempt);
        setIsRecovering(true);
      }

      recordLog('request_started', {
        trigger,
        attempt: decision.nextAttempt,
      });

      let channelProbeSent = false;
      try {
        if (onProbeDataChannelRef.current) {
          channelProbeSent = onProbeDataChannelRef.current();
          if (channelProbeSent) {
            recordLog('datachannel_probe_sent', {
              trigger,
              attempt: decision.nextAttempt,
              channelProbeSent: true,
            });
          }
        }
      } catch {
        channelProbeSent = false;
      }

      let shouldScheduleRetry = false;
      let failureEvent: LockRecoveryEventType | null = null;
      let failureDetail: string | undefined;

      try {
        recordLog('server_read_sent', {
          trigger,
          attempt: decision.nextAttempt,
          channelProbeSent,
        });
        const latest = await withTimeout(
          fetchTelemetryFromServer(activeRoom),
          LOCK_RECOVERY_TIMEOUT_MS,
          'lock_state_server_read_timeout',
        );

        if (!mountedRef.current) return;

        onTelemetryFetchedRef.current(latest);

        const evaluated = evaluateDeviceLockStatus({
          isPaired: isPairedRef.current,
          telemetry: latest,
          liveLockState: liveLockStateRef.current,
          nowMs: Date.now(),
        });

        if (!isLockStatusNeedingRecovery(evaluated.kind)) {
          episodeActiveRef.current = false;
          attemptsRef.current = 0;
          if (mountedRef.current) setAttemptsUsed(0);
          recordLog('reading_confirmed_fresh', {
            trigger,
            attempt: decision.nextAttempt,
            lockKind: evaluated.kind,
            ageMs: evaluated.ageMs,
            channelProbeSent,
          });
          shouldScheduleRetry = false;
        } else {
          failureEvent = 'reading_still_stale';
          failureDetail = `source=${evaluated.source ?? 'none'}`;
          shouldScheduleRetry = true;
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const isTimeout = err instanceof Error && err.name === 'TimeoutError';
        failureEvent = isTimeout ? 'request_timeout' : 'request_failed';
        failureDetail = err instanceof Error ? err.name : 'unknown_error';
        shouldScheduleRetry = true;
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) {
          setIsRecovering(false);
        }
      }

      if (!mountedRef.current) return;

      if (failureEvent) {
        recordLog(failureEvent, {
          trigger,
          attempt: decision.nextAttempt,
          channelProbeSent,
          detail: failureDetail,
        });
      }

      if (
        shouldScheduleRetry &&
        isPairedRef.current &&
        isLocalOnlineRef.current &&
        isAppForegroundRef.current &&
        isLockStatusNeedingRecovery(lockKindRef.current)
      ) {
        if (attemptsRef.current >= LOCK_RECOVERY_MAX_ATTEMPTS) {
          recordLog('max_attempts_reached', {
            trigger,
            attempt: attemptsRef.current,
            detail: 'aguardando_proximo_retorno_ou_reconexao',
          });
          return;
        }
        const backoffMs = getLockRecoveryBackoffMs(attemptsRef.current);
        recordLog('retry_scheduled', {
          trigger,
          attempt: attemptsRef.current,
          backoffMs,
        });
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void runRecoveryAttempt('retry_timer');
        }, backoffMs);
      }
    },
    [clearRetryTimer, recordLog],
  );

  // Detecta entrada/saída de "?" (stale/unknown), retorno ao primeiro plano e reconexão
  useEffect(() => {
    const prevKind = prevLockKindRef.current;
    const prevOnline = prevOnlineRef.current;
    const prevForeground = prevForegroundRef.current;
    prevLockKindRef.current = lockKind;
    prevOnlineRef.current = isLocalOnline;
    prevForegroundRef.current = isAppForeground;

    const returnedToForeground = !prevForeground && isAppForeground;
    const reconnectedNetwork = !prevOnline && isLocalOnline;
    const enteredStale =
      !isLockStatusNeedingRecovery(prevKind) && isLockStatusNeedingRecovery(lockKind);

    if (!isPaired || !roomCode) {
      clearRetryTimer();
      episodeActiveRef.current = false;
      attemptsRef.current = 0;
      setAttemptsUsed(0);
      setIsRecovering(false);
      return;
    }

    if (!isLockStatusNeedingRecovery(lockKind)) {
      clearRetryTimer();
      if (episodeActiveRef.current) {
        episodeActiveRef.current = false;
        recordLog('reading_confirmed_fresh', {
          lockKind,
          ageMs: lockAgeMsRef.current,
          detail: 'live_or_snapshot_update',
        });
      }
      if (attemptsRef.current !== 0) {
        attemptsRef.current = 0;
        setAttemptsUsed(0);
      }
      return;
    }

    if (!isLocalOnline || !isAppForeground) {
      clearRetryTimer();
      return;
    }

    // Dispara imediatamente em novo episódio de "?", retorno ao primeiro plano ou reconexão
    if (!episodeActiveRef.current || enteredStale) {
      episodeActiveRef.current = true;
      attemptsRef.current = 0;
      setAttemptsUsed(0);
      recordLog('stale_detected', {
        trigger: 'stale_detected',
        attempt: 0,
        lockKind,
        ageMs: lockAgeMsRef.current,
      });
      void runRecoveryAttempt('stale_detected');
      return;
    }

    if (returnedToForeground) {
      attemptsRef.current = 0;
      setAttemptsUsed(0);
      void runRecoveryAttempt('foreground_return');
      return;
    }

    if (reconnectedNetwork) {
      attemptsRef.current = 0;
      setAttemptsUsed(0);
      void runRecoveryAttempt('network_reconnect');
    }
  }, [
    clearRetryTimer,
    isAppForeground,
    isLocalOnline,
    isPaired,
    lockKind,
    recordLog,
    roomCode,
    runRecoveryAttempt,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  const triggerNow = useCallback(
    (trigger: LockRecoveryTrigger = 'manual_transmission_click') => {
      if (!isPairedRef.current || !roomCodeRef.current) return;
      if (!isLockStatusNeedingRecovery(lockKindRef.current)) return;
      clearRetryTimer();
      episodeActiveRef.current = true;
      attemptsRef.current = 0;
      if (mountedRef.current) {
        setAttemptsUsed(0);
      }
      void runRecoveryAttempt(trigger);
    },
    [clearRetryTimer, runRecoveryAttempt],
  );

  return {
    isRecovering,
    attemptsUsed,
    lastEvent,
    logs,
    triggerNow,
  };
}
