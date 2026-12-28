import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LOCK_STATE_FRESH_WINDOW_MS,
  evaluateDeviceLockStatus,
} from '../src/lib/connectionState.ts';
import {
  LOCK_RECOVERY_BACKOFF_MS,
  LOCK_RECOVERY_MAX_ATTEMPTS,
  appendLockRecoveryLog,
  decideLockRecoveryAction,
  formatLockRecoveryLogEntry,
  getLockRecoveryBackoffMs,
  isLockStatusNeedingRecovery,
  withTimeout,
  type LockRecoveryLogEntry,
} from '../src/lib/lockStateRecovery.ts';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

test('recuperação automática "?": detecção stale/unknown, backoff exponencial e proteção contra loops/duplicação', () => {
  assert.equal(isLockStatusNeedingRecovery('stale'), true);
  assert.equal(isLockStatusNeedingRecovery('unknown'), true);
  assert.equal(isLockStatusNeedingRecovery('locked'), false);
  assert.equal(isLockStatusNeedingRecovery('unlocked'), false);
  assert.equal(isLockStatusNeedingRecovery('unpaired'), false);

  assert.equal(LOCK_RECOVERY_MAX_ATTEMPTS, LOCK_RECOVERY_BACKOFF_MS.length);
  assert.deepEqual([...LOCK_RECOVERY_BACKOFF_MS], [15_000, 30_000, 60_000, 120_000]);
  assert.equal(getLockRecoveryBackoffMs(1), 15_000);
  assert.equal(getLockRecoveryBackoffMs(2), 30_000);
  assert.equal(getLockRecoveryBackoffMs(3), 60_000);
  assert.equal(getLockRecoveryBackoffMs(4), 120_000);
  assert.equal(getLockRecoveryBackoffMs(99), 120_000);

  // Sem pareamento ou já confirmado fresco -> reset
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: false,
      isLocalOnline: true,
      isAppForeground: true,
      lockKind: 'stale',
      inFlight: false,
      attemptsUsed: 2,
      trigger: 'stale_detected',
    }),
    { action: 'reset', reason: 'unpaired' },
  );
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: true,
      isAppForeground: true,
      lockKind: 'unlocked',
      inFlight: false,
      attemptsUsed: 2,
      trigger: 'stale_detected',
    }),
    { action: 'reset', reason: 'confirmed_fresh' },
  );

  // Offline, segundo plano ou requisição em andamento -> skip (sem duplicar)
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: false,
      isAppForeground: true,
      lockKind: 'stale',
      inFlight: false,
      attemptsUsed: 0,
      trigger: 'stale_detected',
    }),
    { action: 'skip', reason: 'offline' },
  );
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: true,
      isAppForeground: false,
      lockKind: 'stale',
      inFlight: false,
      attemptsUsed: 0,
      trigger: 'stale_detected',
    }),
    { action: 'skip', reason: 'background' },
  );
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: true,
      isAppForeground: true,
      lockKind: 'stale',
      inFlight: true,
      attemptsUsed: 1,
      trigger: 'foreground_return',
    }),
    { action: 'skip', reason: 'in_flight' },
  );

  // Disparo normal e limite máximo de tentativas
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: true,
      isAppForeground: true,
      lockKind: 'stale',
      inFlight: false,
      attemptsUsed: 0,
      trigger: 'stale_detected',
    }),
    { action: 'request', nextAttempt: 1, trigger: 'stale_detected' },
  );
  assert.deepEqual(
    decideLockRecoveryAction({
      isPaired: true,
      isLocalOnline: true,
      isAppForeground: true,
      lockKind: 'unknown',
      inFlight: false,
      attemptsUsed: LOCK_RECOVERY_MAX_ATTEMPTS,
      trigger: 'retry_timer',
    }),
    { action: 'exhausted', reason: 'max_attempts_reached' },
  );
});

test('recuperação automática "?": nunca mascara timestamp antigo e só limpa "?" após confirmação real de E', () => {
  const now = 1_700_000_500_000;
  const staleTs = { toMillis: () => now - LOCK_STATE_FRESH_WINDOW_MS - 5_000 };
  const freshTs = { toMillis: () => now - 2_000 };

  const stillStale = evaluateDeviceLockStatus({
    isPaired: true,
    telemetry: {
      deviceLocked: false,
      screenOn: true,
      lockStateUpdatedAt: staleTs as never,
    },
    nowMs: now,
  });
  assert.equal(stillStale.kind, 'stale');
  assert.equal(stillStale.canRequestMedia, false);

  const confirmedFresh = evaluateDeviceLockStatus({
    isPaired: true,
    telemetry: {
      deviceLocked: false,
      screenOn: true,
      lockStateUpdatedAt: freshTs as never,
    },
    nowMs: now,
  });
  assert.equal(confirmedFresh.kind, 'unlocked');
  assert.equal(confirmedFresh.canRequestMedia, true);
});

test('recuperação automática "?": timeout explícito, falha e logs estruturados em buffer circular', async () => {
  const okVal = await withTimeout(Promise.resolve('fresh'), 200);
  assert.equal(okVal, 'fresh');

  await assert.rejects(
    () =>
      withTimeout(
        new Promise<string>(() => {
          // nunca resolve
        }),
        25,
        'lock_state_server_read_timeout',
      ),
    (err: unknown) => err instanceof Error && err.name === 'TimeoutError',
  );

  const entry: LockRecoveryLogEntry = {
    atMs: 1_700_000_000_000,
    event: 'retry_scheduled',
    trigger: 'stale_detected',
    attempt: 1,
    maxAttempts: LOCK_RECOVERY_MAX_ATTEMPTS,
    lockKind: 'stale',
    ageMs: 140_000,
    backoffMs: 15_000,
    channelProbeSent: false,
    detail: 'source=telemetry',
  };
  const formatted = formatLockRecoveryLogEntry(entry);
  assert.match(formatted, /\[HE\]\[LockRecovery\] retry_scheduled/);
  assert.match(formatted, /kind=stale/);
  assert.match(formatted, /attempt=1\/4/);
  assert.match(formatted, /backoffMs=15000/);
  assert.match(formatted, /dcProbe=false/);

  let logs: LockRecoveryLogEntry[] = [];
  for (let i = 0; i < 45; i++) {
    logs = appendLockRecoveryLog(logs, { ...entry, attempt: i }, 40);
  }
  assert.equal(logs.length, 40);
  assert.equal(logs[0].attempt, 5);
  assert.equal(logs[39].attempt, 44);
});

test('contratos estáticos de integração da recuperação automática "?" em hook, RTC e App.tsx', () => {
  const hook = readProjectFile('src/hooks/useLockStateRecovery.ts');
  assert.match(hook, /fetchTelemetryFromServer/);
  assert.match(hook, /inFlightRef/);
  assert.match(hook, /foreground_return/);
  assert.match(hook, /network_reconnect/);
  assert.match(hook, /datachannel_probe_sent/);
  assert.match(hook, /reading_confirmed_fresh/);
  assert.match(hook, /reading_still_stale/);
  assert.match(hook, /request_timeout/);
  assert.match(hook, /request_failed/);
  assert.match(hook, /retry_scheduled/);

  const rtcHelpers = readProjectFile('src/lib/rtcHelpers.ts');
  assert.match(rtcHelpers, /type: 'request_lock_state'/);

  const rtcHook = readProjectFile('src/hooks/useHeRtcSession.ts');
  assert.match(rtcHook, /requestLockStateProbe/);
  assert.match(rtcHook, /payload\.type === 'request_lock_state'/);

  const app = readProjectFile('src/App.tsx');
  assert.match(app, /useLockStateRecovery\(/);
  assert.match(app, /onTelemetryFetched: setTelemetry/);
  assert.match(app, /onProbeDataChannel: rtc\.requestLockStateProbe/);
});
