import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FOREGROUND_LOCK_CHECK_INTERVAL_MS,
  LOCK_STATE_FRESH_WINDOW_MS,
  LOCATION_FRESH_WINDOW_MS,
  canRequestRemoteMediaFromE,
  derivePeerPresence,
  evaluateDeviceLockStatus,
  evaluateLocationStatus,
  formatDurationSeconds,
  formatRawCoordinatesForCopy,
  formatRelativeAgePtBr,
  hasNewerLocationReading,
} from '../src/lib/connectionState.ts';
import {
  buildPermissionGuidanceCopy,
  evaluateSequentialPermissionsWithReader,
  getRequiredPermissionsForAction,
  hasVersionChangedForPermissionRecheck,
} from '../src/lib/permissionsManager.ts';
import {
  CAMERA_RECONNECT_WINDOW_MS,
  IceCandidateQueue,
  MAX_CANDIDATE_LENGTH,
  MAX_MESSAGE_DOCUMENT_CHARS,
  MESSAGE_CHUNK_MAX_BYTES,
  reassembleMessageChunks,
  splitMessageIntoUtf8Chunks,
  utf8ByteLength,
  MAX_SDP_LENGTH,
  RECONNECT_RESPONSE_TIMEOUT_MS,
  SCREEN_RECONNECT_WINDOW_MS,
  buildRtcConfiguration,
  clampMessageLength,
  describeDeviceControlError,
  describeRtcPhaseLabel,
  describeRtcState,
  getScreenReconnectDelayMs,
  hasTurnServerConfigured,
  hasVideoFrameAdvanced,
  isScreenRecoveryExpired,
  mergePastedMessageText,
  parseDeviceControlAck,
  shouldAutoRetryScreenOnUnlock,
  resolveIncomingMessageSenderLabel,
  resolveOutgoingMessageStatusLabel,
  shouldAnswerIncomingScreenOffer,
  shouldApplyAnswerSdp,
  validateCandidatePayload,
  validateSignalPayload,
} from '../src/lib/rtcHelpers.ts';

describe('connectionState', () => {
  it('derives offline_local when navigator is offline', () => {
    const result = derivePeerPresence({
      isLocalOnline: false,
      room: { status: 'paired', guestUid: 'e-uid', guestName: 'E' },
      telemetry: null,
      nowMs: 100_000,
    });
    assert.equal(result.status, 'offline_local');
  });

  it('derives nao_pareado when room is waiting', () => {
    const result = derivePeerPresence({
      isLocalOnline: true,
      room: { status: 'waiting', guestUid: null, guestName: null },
      telemetry: null,
    });
    assert.equal(result.status, 'nao_pareado');
  });

  it('derives aguardando_app_e when paired without telemetry', () => {
    const result = derivePeerPresence({
      isLocalOnline: true,
      room: { status: 'paired', guestUid: 'e-uid', guestName: 'Celular E' },
      telemetry: null,
    });
    assert.equal(result.status, 'aguardando_app_e');
  });

  it('derives sinal_recente when telemetry is within 2 minutes', () => {
    const now = 1_000_000;
    const result = derivePeerPresence({
      isLocalOnline: true,
      room: { status: 'paired', guestUid: 'e-uid', guestName: 'Celular E' },
      telemetry: { updatedAt: { toMillis: () => now - 30_000 } as never },
      nowMs: now,
    });
    assert.equal(result.status, 'sinal_recente');
    assert.match(result.label, /30s/);
  });

  it('derives sem_sinal_recente when telemetry is older than 2 minutes', () => {
    const now = 1_000_000;
    const result = derivePeerPresence({
      isLocalOnline: true,
      room: { status: 'paired', guestUid: 'e-uid', guestName: 'Celular E' },
      telemetry: { updatedAt: { toMillis: () => now - 5 * 60_000 } as never },
      nowMs: now,
    });
    assert.equal(result.status, 'sem_sinal_recente');
    assert.match(result.label, /5 min/);
  });

  it('formats relative age and call duration accurately', () => {
    assert.equal(formatRelativeAgePtBr(2_000), 'agora');
    assert.equal(formatRelativeAgePtBr(42_000), 'há 42s');
    assert.equal(formatRelativeAgePtBr(180_000), 'há 3 min');
    assert.equal(formatRelativeAgePtBr(7_200_000), 'há 2h');
    assert.equal(formatDurationSeconds(0), '00:00');
    assert.equal(formatDurationSeconds(65), '01:05');
    assert.equal(formatDurationSeconds(600), '10:00');
  });
});

describe('evaluateLocationStatus', () => {
  it('blocks coordinates when unpaired or locationSharing is disabled', () => {
    const unpaired = evaluateLocationStatus({
      isPaired: false,
      telemetry: {
        lat: -23.55,
        lng: -46.63,
        accuracyMeters: 15,
        locationSharing: true,
      },
    });
    assert.equal(unpaired.kind, 'unpaired');
    assert.equal(unpaired.lat, null);

    const disabled = evaluateLocationStatus({
      isPaired: true,
      telemetry: {
        lat: -23.55,
        lng: -46.63,
        accuracyMeters: 15,
        locationSharing: false,
      },
    });
    assert.equal(disabled.kind, 'sharing_disabled');
    assert.equal(disabled.lat, null);
  });

  it('distinguishes current location from stale (>5 min) and unavailable coordinates', () => {
    const now = 2_000_000;
    const current = evaluateLocationStatus({
      isPaired: true,
      telemetry: {
        lat: -23.5505,
        lng: -46.6333,
        accuracyMeters: 12,
        locationSharing: true,
        locationUpdatedAt: { toMillis: () => now - 60_000 } as never,
      },
      nowMs: now,
    });
    assert.equal(current.kind, 'current');
    assert.equal(current.lat, -23.5505);
    assert.equal(current.accuracyMeters, 12);

    const stale = evaluateLocationStatus({
      isPaired: true,
      telemetry: {
        lat: -23.5505,
        lng: -46.6333,
        accuracyMeters: 20,
        locationSharing: true,
        locationUpdatedAt: {
          toMillis: () => now - LOCATION_FRESH_WINDOW_MS - 10_000,
        } as never,
      },
      nowMs: now,
    });
    assert.equal(stale.kind, 'stale');
    assert.match(stale.label, /desatualizada/i);

    const unavailable = evaluateLocationStatus({
      isPaired: true,
      telemetry: {
        lat: null,
        lng: null,
        accuracyMeters: null,
        locationSharing: true,
      },
      nowMs: now,
    });
    assert.equal(unavailable.kind, 'unavailable');
  });
});

describe('IceCandidateQueue', () => {
  it('enqueues unique candidates and drains cleanly', () => {
    const q = new IceCandidateQueue(3);
    assert.equal(
      q.enqueue({ candidate: 'cand:1', sdpMid: '0', sdpMLineIndex: 0 }),
      true,
    );
    assert.equal(
      q.enqueue({ candidate: 'cand:1', sdpMid: '0', sdpMLineIndex: 0 }),
      false,
    );
    assert.equal(
      q.enqueue({ candidate: '', sdpMid: '0', sdpMLineIndex: 0 }),
      false,
    );
    assert.equal(q.size(), 1);
    const drained = q.drain();
    assert.equal(drained.length, 1);
    assert.equal(q.size(), 0);
  });

  it('caps queue size to prevent unbounded memory growth', () => {
    const q = new IceCandidateQueue(2);
    q.enqueue({ candidate: 'c1', sdpMid: '0', sdpMLineIndex: 0 });
    q.enqueue({ candidate: 'c2', sdpMid: '0', sdpMLineIndex: 0 });
    q.enqueue({ candidate: 'c3', sdpMid: '0', sdpMLineIndex: 0 });
    assert.equal(q.size(), 2);
    assert.deepEqual(
      q.drain().map((c) => c.candidate),
      ['c2', 'c3'],
    );
  });
});

describe('signaling validation and role resolution', () => {
  it('removes artificial 4922 limit and preserves full pasted text losslessly', () => {
    const big = 'x'.repeat(50_000);
    assert.equal(clampMessageLength(big).length, 50_000);

    const pasted = mergePastedMessageText({
      currentText: 'a'.repeat(4910),
      pastedText: 'bcdefghijklmnopqrstuvwxyz',
      selectionStart: 4910,
      selectionEnd: 4910,
    });
    assert.equal(pasted.nextText.length, 4935);
    assert.equal(pasted.nextCursor, 4935);

    const replaced = mergePastedMessageText({
      currentText: 'hello world',
      pastedText: 'XYZ',
      selectionStart: 6,
      selectionEnd: 11,
    });
    assert.equal(replaced.nextText, 'hello XYZ');
    assert.equal(replaced.nextCursor, 9);
  });

  it('splits and reassembles huge UTF-8/emoji messages cleanly without losing data', () => {
    assert.equal(
      validateSignalPayload({ messageText: 'a'.repeat(MAX_MESSAGE_DOCUMENT_CHARS) }).ok,
      true,
    );
    assert.equal(
      validateSignalPayload({ messageText: 'a'.repeat(MAX_MESSAGE_DOCUMENT_CHARS + 1) }).ok,
      false,
    );
    assert.equal(
      validateSignalPayload({ offerSdp: 'x'.repeat(MAX_SDP_LENGTH + 1) }).ok,
      false,
    );

    const emojiHeavy = 'Olá 🌍🔥❤️✨\n'.repeat(25_000);
    const chunks = splitMessageIntoUtf8Chunks(emojiHeavy, MESSAGE_CHUNK_MAX_BYTES);
    assert.ok(chunks.length >= 2);
    for (const part of chunks) {
      assert.ok(utf8ByteLength(part) <= MESSAGE_CHUNK_MAX_BYTES);
    }
    const map = new Map<number, string>(chunks.map((text, idx) => [idx, text]));
    assert.equal(reassembleMessageChunks(map, chunks.length), emojiHeavy);
    assert.equal(
      validateCandidatePayload({ candidate: 'c'.repeat(MAX_CANDIDATE_LENGTH) }).ok,
      true,
    );
    assert.equal(
      validateCandidatePayload({ candidate: 'c'.repeat(MAX_CANDIDATE_LENGTH + 1) }).ok,
      false,
    );
    assert.equal(
      validateCandidatePayload({ candidate: 'ok', sdpMLineIndex: 11 }).ok,
      false,
    );
  });

  it('applies answerSdp only for the offer creator (fromUid) on both call and screen', () => {
    const screenOfferByH = {
      type: 'screen_share' as const,
      status: 'accepted' as const,
      fromUid: 'h-uid',
      toUid: 'e-uid',
      offerSdp: 'offer',
      answerSdp: 'answer',
    };
    assert.equal(
      shouldApplyAnswerSdp({
        channel: 'screen',
        signal: screenOfferByH,
        myUid: 'h-uid',
        hasRemoteDescription: false,
      }),
      true,
    );
    assert.equal(
      shouldApplyAnswerSdp({
        channel: 'screen',
        signal: screenOfferByH,
        myUid: 'e-uid',
        hasRemoteDescription: false,
      }),
      false,
    );
  });

  it('answers incoming screen offer sent by E to H', () => {
    const screenOfferByE = {
      type: 'screen_share' as const,
      status: 'accepted' as const,
      fromUid: 'e-uid',
      toUid: 'h-uid',
      offerSdp: 'offer-from-e',
      answerSdp: null,
    };
    assert.equal(
      shouldAnswerIncomingScreenOffer({
        signal: screenOfferByE,
        myUid: 'h-uid',
        hasPeerConnection: false,
      }),
      true,
    );
    assert.equal(
      shouldAnswerIncomingScreenOffer({
        signal: screenOfferByE,
        myUid: 'h-uid',
        hasPeerConnection: true,
      }),
      false,
    );
  });
});

describe('RTC config, states, DataChannel ACKs, and message labels', () => {
  it('builds STUN-only config by default and detects optional TURN', () => {
    const stunOnly = buildRtcConfiguration();
    assert.equal(hasTurnServerConfigured(stunOnly), false);
    const withTurn = buildRtcConfiguration({
      turnUrl: 'turns:turn.example.com:443',
      turnUsername: 'user',
      turnCredential: 'pass',
    });
    assert.equal(hasTurnServerConfigured(withTurn), true);
  });

  it('maps WebRTC states and labels accurately', () => {
    assert.equal(describeRtcState('connected', 'checking'), 'connected');
    assert.equal(describeRtcState('disconnected', 'connected'), 'connected');
    assert.equal(describeRtcState('failed', 'failed'), 'failed');
    assert.equal(describeRtcState('disconnected', 'disconnected'), 'reconnecting');
    assert.equal(describeRtcPhaseLabel('reconnecting'), 'Reconectando…');
  });

  it('validates DataChannel ACK payloads and maps flash errors without unproven battery claims', () => {
    assert.deepEqual(parseDeviceControlAck('{"type":"torch_state","enabled":true}'), {
      type: 'torch_state',
      enabled: true,
    });
    assert.deepEqual(
      parseDeviceControlAck('{"type":"camera_facing","facing":"front"}'),
      { type: 'camera_facing', facing: 'front' },
    );
    assert.equal(parseDeviceControlAck('{"type":"torch_state","enabled":"yes"}'), null);
    assert.equal(parseDeviceControlAck('not-json'), null);

    const frontErr = describeDeviceControlError('front_camera');
    assert.match(frontErr, /frontal/i);
    const busyErr = describeDeviceControlError('camera_in_use');
    assert.match(busyErr, /ocupada/i);
    const genericNoFlash = describeDeviceControlError('no_flash');
    assert.doesNotMatch(genericNoFlash, /15%|bateria/i);
  });

  it('unifies 3s retry window for camera and screen share plus decoded frame checks', () => {
    assert.equal(RECONNECT_RESPONSE_TIMEOUT_MS, 3_000);
    assert.equal(CAMERA_RECONNECT_WINDOW_MS, 3_000);
    assert.equal(SCREEN_RECONNECT_WINDOW_MS, 3_000);
    assert.equal(getScreenReconnectDelayMs(0), 200);
    assert.equal(getScreenReconnectDelayMs(1), 1400);
    assert.equal(getScreenReconnectDelayMs(99), 1400);

    assert.equal(isScreenRecoveryExpired(null, 100_000), false);
    assert.equal(isScreenRecoveryExpired(1_000, 1_000 + SCREEN_RECONNECT_WINDOW_MS - 1), false);
    assert.equal(isScreenRecoveryExpired(1_000, 1_000 + SCREEN_RECONNECT_WINDOW_MS), true);

    assert.equal(
      hasVideoFrameAdvanced({ videoWidth: 0, videoHeight: 0, videoFrameCallbackFired: true }),
      false,
    );
    assert.equal(
      hasVideoFrameAdvanced({
        videoWidth: 720,
        videoHeight: 1600,
        totalVideoFrames: 5,
        baselineTotalVideoFrames: 5,
        framesDecoded: 10,
        baselineFramesDecoded: 10,
        videoFrameCallbackFired: false,
      }),
      false,
    );
    assert.equal(
      hasVideoFrameAdvanced({
        videoWidth: 720,
        videoHeight: 1600,
        framesDecoded: 11,
        baselineFramesDecoded: 10,
      }),
      true,
    );
  });

  it('resolves outgoing message status and dynamic incoming sender label without E references', () => {
    const ringing = resolveOutgoingMessageStatusLabel('ringing');
    assert.equal(ringing.tone, 'pending');
    assert.doesNotMatch(ringing.label, /\bE\b/);
    assert.equal(resolveOutgoingMessageStatusLabel('ended').tone, 'confirmed');
    const rejected = resolveOutgoingMessageStatusLabel('rejected');
    assert.equal(rejected.tone, 'rejected');
    assert.doesNotMatch(rejected.label, /\bE\b/);
    assert.equal(
      resolveIncomingMessageSenderLabel({
        fromUid: 'e-uid',
        hostUid: 'h-uid',
        guestName: 'Emily',
        hostName: 'Celular H',
      }),
      'Mensagem de Emily',
    );
    assert.equal(
      resolveIncomingMessageSenderLabel({
        fromUid: 'e-uid',
        hostUid: 'h-uid',
        guestName: null,
        hostName: 'Celular H',
      }),
      'Mensagem de Outro aparelho',
    );
    assert.equal(
      resolveIncomingMessageSenderLabel({
        fromUid: 'h-uid',
        hostUid: 'h-uid',
        guestName: 'Emily',
        hostName: 'Celular H',
      }),
      'Mensagem de Celular H',
    );
  });
});

describe('permissionsManager', () => {
  it('requests zero local permissions for receive-only modes and GPS viewing', () => {
    assert.deepEqual(getRequiredPermissionsForAction('camera_recvonly'), []);
    assert.deepEqual(getRequiredPermissionsForAction('mic_recvonly'), []);
    assert.deepEqual(getRequiredPermissionsForAction('screen_view'), []);
    assert.deepEqual(getRequiredPermissionsForAction('gps_view'), []);
    assert.deepEqual(getRequiredPermissionsForAction('startup'), ['notifications']);
    assert.deepEqual(getRequiredPermissionsForAction('camera_sendrecv'), [
      'microphone',
      'camera',
    ]);
  });

  it('requests missing permissions sequentially without simultaneous prompts', async () => {
    const requestedOrder: string[] = [];
    const result = await evaluateSequentialPermissionsWithReader({
      required: ['microphone', 'camera'],
      readStates: async () => ({
        notifications: 'granted',
        microphone: 'prompt',
        camera: 'prompt',
      }),
      requestOne: async (perm) => {
        requestedOrder.push(perm);
        return { state: 'granted', granted: true, permanentlyDenied: false };
      },
    });
    assert.equal(result.granted, true);
    assert.deepEqual(requestedOrder, ['microphone', 'camera']);
  });

  it('stops sequence and returns Android Settings guidance when permanently denied', async () => {
    const requestedOrder: string[] = [];
    const result = await evaluateSequentialPermissionsWithReader({
      required: ['microphone', 'camera'],
      readStates: async () => ({
        notifications: 'granted',
        microphone: 'denied',
        camera: 'prompt',
      }),
      requestOne: async (perm) => {
        requestedOrder.push(perm);
        return { state: 'granted', granted: true, permanentlyDenied: false };
      },
    });
    assert.equal(result.granted, false);
    assert.equal(result.blockedPermission, 'microphone');
    assert.equal(result.permanentlyDenied, true);
    assert.equal(requestedOrder.length, 0);
    assert.equal(result.guidance?.settingsTarget, 'app');
    assert.equal(
      buildPermissionGuidanceCopy('notifications', true).settingsTarget,
      'notifications',
    );
  });

  it('detects versionCode changes cleanly for APK updates', () => {
    assert.equal(hasVersionChangedForPermissionRecheck(2, null), true);
    assert.equal(hasVersionChangedForPermissionRecheck(2, '1'), true);
    assert.equal(hasVersionChangedForPermissionRecheck(2, '2'), false);
    assert.equal(hasVersionChangedForPermissionRecheck(null, '1'), false);
  });
});
describe('GPS coordinate copy & refresh comparison helpers', () => {
  it('formats real coordinates without unnecessary rounding', () => {
    assert.equal(
      formatRawCoordinatesForCopy(-30.639116, -51.70465),
      '-30.639116, -51.70465',
    );
    assert.equal(
      formatRawCoordinatesForCopy(-23.5505204, -46.6333091),
      '-23.5505204, -46.6333091',
    );
  });

  it('never treats an identical or older reading as a fresh GPS update', () => {
    const base = {
      lat: -30.639116,
      lng: -51.70465,
      accuracyMeters: 25,
      locationUpdatedAt: { toMillis: () => 1_700_000_000_000 } as never,
      updatedAt: { toMillis: () => 1_700_000_000_000 } as never,
    };
    const identical = { ...base };
    const older = {
      ...base,
      locationUpdatedAt: { toMillis: () => 1_699_999_990_000 } as never,
    };
    const newerTimestamp = {
      ...base,
      locationUpdatedAt: { toMillis: () => 1_700_000_060_000 } as never,
    };
    const movedCoords = {
      ...base,
      lat: -30.6395,
    };

    assert.equal(hasNewerLocationReading(base, identical), false);
    assert.equal(hasNewerLocationReading(base, older), false);
    assert.equal(hasNewerLocationReading(base, newerTimestamp), true);
    assert.equal(hasNewerLocationReading(base, movedCoords), true);
    assert.equal(hasNewerLocationReading(null, base), true);
    assert.equal(hasNewerLocationReading(base, null), false);
  });
});


describe('device_lock_state parsing and E lock gating', () => {
  it('parses valid device_lock_state payloads and rejects invalid ones', () => {
    assert.deepEqual(
      parseDeviceControlAck(
        JSON.stringify({
          type: 'device_lock_state',
          locked: true,
          screenOn: false,
          updatedAtMs: 1_700_000_000_000,
        }),
      ),
      {
        type: 'device_lock_state',
        locked: true,
        screenOn: false,
        updatedAtMs: 1_700_000_000_000,
      },
    );

    assert.deepEqual(
      parseDeviceControlAck(
        JSON.stringify({
          type: 'device_lock_state',
          locked: false,
          screenOn: true,
        }),
      ),
      {
        type: 'device_lock_state',
        locked: false,
        screenOn: true,
        updatedAtMs: undefined,
      },
    );

    assert.equal(
      parseDeviceControlAck(
        JSON.stringify({ type: 'device_lock_state', locked: 'yes', screenOn: true }),
      ),
      null,
    );
  });

  it('blocks remote media requests unless E is freshly confirmed unlocked and screen on', () => {
    const now = 1_700_000_100_000;

    const unpaired = evaluateDeviceLockStatus({
      isPaired: false,
      telemetry: null,
      nowMs: now,
    });
    assert.equal(unpaired.kind, 'unpaired');
    assert.equal(canRequestRemoteMediaFromE(unpaired), false);

    const unknown = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: { deviceLocked: null, screenOn: null, lockStateUpdatedAt: null },
      nowMs: now,
    });
    assert.equal(unknown.kind, 'unknown');
    assert.equal(canRequestRemoteMediaFromE(unknown), false);

    const stale = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: false,
        screenOn: true,
        lockStateUpdatedAt: {
          toMillis: () => now - LOCK_STATE_FRESH_WINDOW_MS - 1_000,
        } as never,
      },
      nowMs: now,
    });
    assert.equal(stale.kind, 'stale');
    assert.equal(canRequestRemoteMediaFromE(stale), false);

    assert.equal(FOREGROUND_LOCK_CHECK_INTERVAL_MS, 1_000);

    const lockedKeyguard = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: true,
        screenOn: true,
        lockStateUpdatedAt: { toMillis: () => now - 5_000 } as never,
      },
      nowMs: now,
    });
    assert.equal(lockedKeyguard.kind, 'locked');
    assert.equal(canRequestRemoteMediaFromE(lockedKeyguard), false);
    assert.equal(lockedKeyguard.detail, '');
    assert.doesNotMatch(lockedKeyguard.label, /\bE\b/);

    const screenOff = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: false,
        screenOn: false,
        lockStateUpdatedAt: { toMillis: () => now - 5_000 } as never,
      },
      nowMs: now,
    });
    assert.equal(screenOff.kind, 'locked');
    assert.equal(canRequestRemoteMediaFromE(screenOff), false);

    const unlocked = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: false,
        screenOn: true,
        lockStateUpdatedAt: { toMillis: () => now - 10_000 } as never,
      },
      nowMs: now,
    });
    assert.equal(unlocked.kind, 'unlocked');
    assert.equal(canRequestRemoteMediaFromE(unlocked), true);

    const liveOverrideLocked = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: false,
        screenOn: true,
        lockStateUpdatedAt: { toMillis: () => now - 20_000 } as never,
      },
      liveLockState: {
        locked: true,
        screenOn: false,
        updatedAtMs: now - 2_000,
      },
      nowMs: now,
    });
    assert.equal(liveOverrideLocked.kind, 'locked');
    assert.equal(canRequestRemoteMediaFromE(liveOverrideLocked), false);
  });
});


describe('device lock clock skew, expiry boundary, session cleanup, and E error codes', () => {
  it('rejects malformed or non-positive updatedAtMs in device_lock_state', () => {
    assert.equal(
      parseDeviceControlAck(
        JSON.stringify({ type: 'device_lock_state', locked: false, screenOn: true, updatedAtMs: -1 }),
      ),
      null,
    );
    assert.equal(
      parseDeviceControlAck(
        JSON.stringify({ type: 'device_lock_state', locked: false, screenOn: true, updatedAtMs: 0 }),
      ),
      null,
    );
    assert.equal(
      parseDeviceControlAck(
        JSON.stringify({ type: 'device_lock_state', locked: false, screenOn: true, updatedAtMs: '123' }),
      ),
      null,
    );
  });

  it('maps specific E camera/control error codes cleanly', () => {
    assert.match(describeDeviceControlError('video_inactive'), /câmera/i);
    assert.match(describeDeviceControlError('single_camera'), /apenas uma câmera/i);
    assert.match(describeDeviceControlError('switch_failed'), /alternar/i);
    assert.match(describeDeviceControlError('front_camera'), /frontal/i);
  });

  it('rejects future timestamps beyond skew tolerance and anchors DataChannel freshness to receivedAtMs', () => {
    const now = 1_700_000_200_000;

    // Relógio adiantado 5 min no Firestore -> nunca liberar como unlocked
    const futureTelemetry = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: false,
        screenOn: true,
        lockStateUpdatedAt: { toMillis: () => now + 5 * 60 * 1000 } as never,
      },
      nowMs: now,
    });
    assert.equal(futureTelemetry.kind, 'unknown');
    assert.equal(canRequestRemoteMediaFromE(futureTelemetry), false);

    // DataChannel com relógio de E adiantado 10 min, mas receivedAtMs real de H:
    // válido enquanto receivedAtMs está dentro da janela, expira corretamente após 2 min!
    const skewedLiveFresh = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: null,
      liveLockState: {
        locked: false,
        screenOn: true,
        updatedAtMs: now + 10 * 60 * 1000,
        receivedAtMs: now - 10_000,
      },
      nowMs: now,
    });
    assert.equal(skewedLiveFresh.kind, 'unlocked');
    assert.equal(skewedLiveFresh.source, 'datachannel');
    assert.equal(skewedLiveFresh.expiresAtMs, now - 10_000 + LOCK_STATE_FRESH_WINDOW_MS);

    const skewedLiveExpired = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: null,
      liveLockState: {
        locked: false,
        screenOn: true,
        updatedAtMs: now + 10 * 60 * 1000,
        receivedAtMs: now - LOCK_STATE_FRESH_WINDOW_MS - 1,
      },
      nowMs: now,
    });
    assert.equal(skewedLiveExpired.kind, 'stale');
    assert.equal(canRequestRemoteMediaFromE(skewedLiveExpired), false);

    // DataChannel com relógio de E atrasado 10 min, mas recebido agora por H:
    const laggingClockLive = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: null,
      liveLockState: {
        locked: true,
        screenOn: false,
        updatedAtMs: now - 10 * 60 * 1000,
        receivedAtMs: now - 5_000,
      },
      nowMs: now,
    });
    assert.equal(laggingClockLive.kind, 'locked');
    assert.equal(canRequestRemoteMediaFromE(laggingClockLive), false);
  });

  it('prefers fresher server timestamp over older DataChannel reading and clears cleanly to unknown', () => {
    const now = 1_700_000_300_000;

    const serverNewer = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: {
        deviceLocked: true,
        screenOn: true,
        lockStateUpdatedAt: { toMillis: () => now - 2_000 } as never,
      },
      liveLockState: {
        locked: false,
        screenOn: true,
        updatedAtMs: now - 25_000,
        receivedAtMs: now - 25_000,
      },
      nowMs: now,
    });
    assert.equal(serverNewer.kind, 'locked');
    assert.equal(serverNewer.source, 'telemetry');

    // Após encerramento da chamada (liveLockState = null) sem telemetria de bloqueio -> unknown
    const afterCleanup = evaluateDeviceLockStatus({
      isPaired: true,
      telemetry: { deviceLocked: null, screenOn: null, lockStateUpdatedAt: null },
      liveLockState: null,
      nowMs: now,
    });
    assert.equal(afterCleanup.kind, 'unknown');
    assert.equal(canRequestRemoteMediaFromE(afterCleanup), false);
  });
});

describe('shouldAutoRetryScreenOnUnlock', () => {
  it('triggers automatic screen request only once E unlocks after being locked in timed_out screen share', () => {
    assert.equal(
      shouldAutoRetryScreenOnUnlock({
        screenViewOpen: true,
        recoveryState: 'timed_out',
        lockKind: 'unlocked',
        wasLockedDuringSession: true,
      }),
      true,
    );

    assert.equal(
      shouldAutoRetryScreenOnUnlock({
        screenViewOpen: true,
        recoveryState: 'timed_out',
        lockKind: 'unlocked',
        wasLockedDuringSession: false,
      }),
      false,
    );

    assert.equal(
      shouldAutoRetryScreenOnUnlock({
        screenViewOpen: true,
        recoveryState: 'timed_out',
        lockKind: 'locked',
        wasLockedDuringSession: true,
      }),
      false,
    );
    assert.equal(
      shouldAutoRetryScreenOnUnlock({
        screenViewOpen: true,
        recoveryState: 'reconnecting',
        lockKind: 'unlocked',
        wasLockedDuringSession: true,
      }),
      false,
    );
  });
});
