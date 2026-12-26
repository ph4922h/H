import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  derivePeerPresence,
  formatDurationSeconds,
  formatRelativeAgePtBr,
} from '../src/lib/connectionState.ts';
import {
  IceCandidateQueue,
  MAX_CANDIDATE_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_SDP_LENGTH,
  buildRtcConfiguration,
  describeRtcPhaseLabel,
  describeRtcState,
  hasTurnServerConfigured,
  parseDeviceControlAck,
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
  it('validates Firestore rule size limits strictly', () => {
    assert.equal(
      validateSignalPayload({ messageText: 'a'.repeat(MAX_MESSAGE_LENGTH) }).ok,
      true,
    );
    assert.equal(
      validateSignalPayload({ messageText: 'a'.repeat(MAX_MESSAGE_LENGTH + 1) }).ok,
      false,
    );
    assert.equal(
      validateSignalPayload({ offerSdp: 'x'.repeat(MAX_SDP_LENGTH + 1) }).ok,
      false,
    );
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

  it('validates DataChannel ACK payloads safely', () => {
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
  });

  it('resolves outgoing message status and dynamic incoming sender label', () => {
    assert.equal(resolveOutgoingMessageStatusLabel('ringing').tone, 'pending');
    assert.equal(resolveOutgoingMessageStatusLabel('ended').tone, 'confirmed');
    assert.equal(resolveOutgoingMessageStatusLabel('rejected').tone, 'rejected');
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
        fromUid: 'h-uid',
        hostUid: 'h-uid',
        guestName: 'Emily',
        hostName: 'Celular H',
      }),
      'Mensagem de Celular H',
    );
  });
});
