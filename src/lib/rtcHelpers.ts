import type { SignalChannel, SignalDoc, SignalStatus } from '../services/webrtcService';

export const MESSAGE_CHUNK_MAX_BYTES = 180_000;
export const MAX_MESSAGE_DOCUMENT_CHARS = 200_000;
export const MAX_SDP_LENGTH = 16000;
export const MAX_CANDIDATE_LENGTH = 2048;
export const MAX_SDP_MID_LENGTH = 64;
export const MEDIA_REQUEST_TIMEOUT_MS = 45_000;
export const RECONNECT_RESPONSE_TIMEOUT_MS = 3_000;
export const SCREEN_ICE_DISCONNECT_GRACE_MS = 12_000;
export const SCREEN_RECONNECT_WINDOW_MS = RECONNECT_RESPONSE_TIMEOUT_MS;
export const CAMERA_RECONNECT_WINDOW_MS = RECONNECT_RESPONSE_TIMEOUT_MS;
export const SCREEN_RECONNECT_BACKOFF_MS = [200, 1400] as const;

export type ScreenRecoveryState = 'idle' | 'reconnecting' | 'timed_out';

export type DeviceControlPayload =
  | { type: 'torch'; enabled: boolean }
  | { type: 'switch_camera' }
  | { type: 'request_lock_state' };

export type DeviceControlAckPayload =
  | { type: 'torch_state'; enabled: boolean }
  | { type: 'camera_facing'; facing: 'front' | 'back' }
  | { type: 'device_lock_state'; locked: boolean; screenOn: boolean; updatedAtMs?: number }
  | { type: 'control_error'; code: string };

export type PeerConnPhase =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'closed';

export type DataChannelStatus = 'closed' | 'connecting' | 'open';

export type MediaCallDirection = 'recvonly' | 'sendrecv';

export interface RtcEnvConfig {
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
}

const DEFAULT_STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
];

export function buildRtcConfiguration(env?: RtcEnvConfig): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    {
      urls: DEFAULT_STUN_URLS,
    },
  ];

  const turnUrl = env?.turnUrl?.trim();
  if (turnUrl) {
    const server: RTCIceServer = { urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean) };
    if (env?.turnUsername?.trim()) {
      server.username = env.turnUsername.trim();
    }
    if (env?.turnCredential?.trim()) {
      server.credential = env.turnCredential.trim();
    }
    if (Array.isArray(server.urls) ? server.urls.length > 0 : Boolean(server.urls)) {
      iceServers.push(server);
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
  };
}

export function hasTurnServerConfigured(config: RTCConfiguration): boolean {
  const servers = config.iceServers ?? [];
  return servers.some((server) => {
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    return urls.some((u) => /^turns?:/i.test(u.trim()));
  });
}

/**
 * Fila segura para ICE candidates remotos que chegam antes de setRemoteDescription().
 * Evita descarte silencioso de candidatos em redes móveis e negociações rápidas.
 */
export class IceCandidateQueue {
  private pending: RTCIceCandidateInit[] = [];
  private seenKeys = new Set<string>();
  private maxSize: number;

  constructor(maxSize = 100) {
    this.maxSize = maxSize;
  }

  private buildKey(candidate: RTCIceCandidateInit): string {
    return `${candidate.sdpMid ?? ''}|${candidate.sdpMLineIndex ?? ''}|${candidate.candidate ?? ''}`;
  }

  enqueue(candidate: RTCIceCandidateInit): boolean {
    if (!candidate.candidate || !candidate.candidate.trim()) return false;
    const key = this.buildKey(candidate);
    if (this.seenKeys.has(key)) return false;
    if (this.pending.length >= this.maxSize) {
      this.pending.shift();
    }
    this.seenKeys.add(key);
    this.pending.push(candidate);
    return true;
  }

  markSeen(candidate: RTCIceCandidateInit): boolean {
    if (!candidate.candidate || !candidate.candidate.trim()) return false;
    const key = this.buildKey(candidate);
    if (this.seenKeys.has(key)) return false;
    this.seenKeys.add(key);
    return true;
  }

  drain(): RTCIceCandidateInit[] {
    const batch = this.pending;
    this.pending = [];
    return batch;
  }

  size(): number {
    return this.pending.length;
  }

  clear(): void {
    this.pending = [];
    this.seenKeys.clear();
  }
}

export async function addOrQueueIceCandidate(
  pc: RTCPeerConnection,
  queue: IceCandidateQueue,
  candidate: RTCIceCandidateInit,
): Promise<'added' | 'queued' | 'duplicate' | 'error'> {
  if (!pc.remoteDescription) {
    return queue.enqueue(candidate) ? 'queued' : 'duplicate';
  }
  if (!queue.markSeen(candidate)) {
    return 'duplicate';
  }
  try {
    await pc.addIceCandidate(candidate);
    return 'added';
  } catch {
    return 'error';
  }
}

export async function flushIceCandidateQueue(
  pc: RTCPeerConnection,
  queue: IceCandidateQueue,
): Promise<number> {
  if (!pc.remoteDescription) return 0;
  const batch = queue.drain();
  let added = 0;
  for (const candidate of batch) {
    try {
      await pc.addIceCandidate(candidate);
      added += 1;
    } catch {
      // Ignora candidato incompatível após renegociação/encerramento
    }
  }
  return added;
}

export function utf8ByteLengthOfCodePoint(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

export function utf8ByteLength(value: string): number {
  let total = 0;
  for (let i = 0; i < value.length; ) {
    const cp = value.codePointAt(i)!;
    total += utf8ByteLengthOfCodePoint(cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return total;
}

/**
 * Divide mensagens longas em partes seguras por bytes UTF-8, respeitando fronteiras
 * de code point (nunca corta emojis/pares substitutos ao meio).
 */
export function splitMessageIntoUtf8Chunks(
  value: string,
  maxBytes: number = MESSAGE_CHUNK_MAX_BYTES,
): string[] {
  if (!value) return [];
  const limit = Math.max(4, maxBytes);
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < value.length; ) {
    const cp = value.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const cpBytes = utf8ByteLengthOfCodePoint(cp);
    if (bytes + cpBytes > limit && i > start) {
      chunks.push(value.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += cpBytes;
    i += step;
  }
  if (start < value.length) {
    chunks.push(value.slice(start));
  }
  return chunks;
}

export function reassembleMessageChunks(
  chunks: Map<number, string>,
  expectedCount: number,
): string | null {
  if (expectedCount <= 0 || chunks.size !== expectedCount) return null;
  let out = '';
  for (let i = 0; i < expectedCount; i++) {
    const part = chunks.get(i);
    if (part === undefined) return null;
    out += part;
  }
  return out;
}

/**
 * Mantida para compatibilidade; sem limite artificial quando maxLength não é especificado.
 */
export function clampMessageLength(value: string, maxLength?: number): string {
  if (maxLength === undefined) return value;
  if (maxLength <= 0) return '';
  return value.slice(0, maxLength);
}

export function mergePastedMessageText(params: {
  currentText: string;
  pastedText: string;
  selectionStart: number;
  selectionEnd: number;
  maxLength?: number;
}): { nextText: string; nextCursor: number } {
  const { currentText, pastedText, selectionStart, selectionEnd, maxLength } = params;
  const safeStart = Math.max(0, Math.min(currentText.length, selectionStart));
  const safeEnd = Math.max(safeStart, Math.min(currentText.length, selectionEnd));
  const before = currentText.slice(0, safeStart);
  const after = currentText.slice(safeEnd);
  const acceptedPaste =
    maxLength === undefined
      ? pastedText
      : pastedText.slice(0, Math.max(0, maxLength - (before.length + after.length)));
  const nextText = clampMessageLength(`${before}${acceptedPaste}${after}`, maxLength);
  const nextCursor = Math.min(nextText.length, safeStart + acceptedPaste.length);
  return { nextText, nextCursor };
}

export function validateSignalPayload(
  payload: Pick<SignalDoc, 'messageText' | 'offerSdp' | 'answerSdp'>,
): { ok: true } | { ok: false; reason: string } {
  if (payload.messageText && payload.messageText.length > MAX_MESSAGE_DOCUMENT_CHARS) {
    return {
      ok: false,
      reason: 'Use envio fragmentado para mensagens acima da capacidade de um único documento do Firestore.',
    };
  }
  if (payload.offerSdp && payload.offerSdp.length > MAX_SDP_LENGTH) {
    return {
      ok: false,
      reason: 'A oferta WebRTC (SDP) excedeu o limite permitido pelo Firestore (16 KB).',
    };
  }
  if (payload.answerSdp && payload.answerSdp.length > MAX_SDP_LENGTH) {
    return {
      ok: false,
      reason: 'A resposta WebRTC (SDP) excedeu o limite permitido pelo Firestore (16 KB).',
    };
  }
  return { ok: true };
}

export function validateCandidatePayload(candidate: {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}): { ok: true } | { ok: false; reason: string } {
  if (!candidate.candidate || candidate.candidate.length === 0) {
    return { ok: false, reason: 'ICE candidate vazio.' };
  }
  if (candidate.candidate.length > MAX_CANDIDATE_LENGTH) {
    return { ok: false, reason: 'ICE candidate excede 2048 caracteres.' };
  }
  if (candidate.sdpMid && candidate.sdpMid.length > MAX_SDP_MID_LENGTH) {
    return { ok: false, reason: 'sdpMid excede 64 caracteres.' };
  }
  if (
    typeof candidate.sdpMLineIndex === 'number' &&
    (candidate.sdpMLineIndex < 0 || candidate.sdpMLineIndex > 10)
  ) {
    return { ok: false, reason: 'sdpMLineIndex fora do intervalo permitido (0–10).' };
  }
  return { ok: true };
}

/**
 * Decide se este aparelho deve aplicar answerSdp para o canal informado.
 * Corrige o bug anterior em screen_share onde fromUid/toUid estavam invertidos:
 * quem enviou o offerSdp (fromUid) é sempre quem deve aplicar o answerSdp.
 */
export function shouldApplyAnswerSdp(params: {
  channel: Extract<SignalChannel, 'call' | 'screen'>;
  signal: SignalDoc | null;
  myUid: string | null;
  hasRemoteDescription: boolean;
}): boolean {
  const { signal, myUid, hasRemoteDescription } = params;
  if (!signal || !myUid || hasRemoteDescription) return false;
  return (
    signal.status === 'accepted' &&
    signal.fromUid === myUid &&
    Boolean(signal.answerSdp)
  );
}

/**
 * Decide se este aparelho (normalmente H) deve criar answerSdp para uma oferta de tela
 * iniciada e autorizada por E (fromUid: E, toUid: H, status: 'accepted', offerSdp preenchido).
 */
export function shouldAnswerIncomingScreenOffer(params: {
  signal: SignalDoc | null;
  myUid: string | null;
  hasPeerConnection: boolean;
}): boolean {
  const { signal, myUid, hasPeerConnection } = params;
  if (!signal || !myUid || hasPeerConnection) return false;
  return (
    signal.type === 'screen_share' &&
    signal.status === 'accepted' &&
    signal.toUid === myUid &&
    Boolean(signal.offerSdp) &&
    !signal.answerSdp
  );
}

export function describeRtcState(
  connectionState?: RTCPeerConnectionState | string,
  iceConnectionState?: RTCIceConnectionState | string,
): PeerConnPhase {
  if (connectionState === 'connected' || iceConnectionState === 'connected' || iceConnectionState === 'completed') {
    return 'connected';
  }
  if (connectionState === 'failed' || iceConnectionState === 'failed') {
    return 'failed';
  }
  if (connectionState === 'closed' || iceConnectionState === 'closed') {
    return 'closed';
  }
  if (connectionState === 'disconnected' || iceConnectionState === 'disconnected') {
    return 'reconnecting';
  }
  if (connectionState === 'connecting' || iceConnectionState === 'checking' || iceConnectionState === 'new') {
    return 'connecting';
  }
  return 'idle';
}

export function describeRtcPhaseLabel(phase: PeerConnPhase): string {
  switch (phase) {
    case 'connecting':
      return 'Negociando conexão direta…';
    case 'connected':
      return 'Conectado';
    case 'reconnecting':
      return 'Reconectando…';
    case 'failed':
      return 'Falha na conexão P2P';
    case 'closed':
      return 'Conexão encerrada';
    case 'idle':
    default:
      return 'Inativo';
  }
}

export function parseDeviceControlAck(raw: string): DeviceControlAckPayload | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed.type === 'torch_state' && typeof parsed.enabled === 'boolean') {
      return { type: 'torch_state', enabled: parsed.enabled };
    }
    if (
      parsed.type === 'camera_facing' &&
      (parsed.facing === 'front' || parsed.facing === 'back')
    ) {
      return { type: 'camera_facing', facing: parsed.facing };
    }
    if (
      parsed.type === 'device_lock_state' &&
      typeof parsed.locked === 'boolean' &&
      typeof parsed.screenOn === 'boolean'
    ) {
      let updatedAtMs: number | undefined;
      if (parsed.updatedAtMs !== undefined && parsed.updatedAtMs !== null) {
        if (
          typeof parsed.updatedAtMs !== 'number' ||
          !Number.isFinite(parsed.updatedAtMs) ||
          parsed.updatedAtMs <= 0
        ) {
          return null;
        }
        updatedAtMs = parsed.updatedAtMs;
      }
      return {
        type: 'device_lock_state',
        locked: parsed.locked,
        screenOn: parsed.screenOn,
        updatedAtMs,
      };
    }
    if (parsed.type === 'control_error' && typeof parsed.code === 'string') {
      return { type: 'control_error', code: parsed.code.slice(0, 64) };
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveOutgoingMessageStatusLabel(
  status: SignalStatus | null | undefined,
): { label: string; tone: 'pending' | 'confirmed' | 'rejected' | 'neutral' } {
  switch (status) {
    case 'ringing':
      return { label: 'Aguardando confirmação (OK)', tone: 'pending' };
    case 'ended':
      return { label: 'Confirmada / encerrada', tone: 'confirmed' };
    case 'accepted':
      return { label: 'Exibida no outro aparelho', tone: 'confirmed' };
    case 'rejected':
      return { label: 'Recusada pelo outro aparelho', tone: 'rejected' };
    default:
      return { label: 'Enviada', tone: 'neutral' };
  }
}

export function resolveIncomingMessageSenderLabel(params: {
  fromUid: string | null | undefined;
  hostUid: string | null | undefined;
  guestName?: string | null;
  hostName?: string | null;
}): string {
  const { fromUid, hostUid, guestName, hostName } = params;
  if (!fromUid) return 'Mensagem recebida';
  if (hostUid && fromUid === hostUid) {
    return `Mensagem de ${hostName?.trim() || 'H'}`;
  }
  return `Mensagem de ${guestName?.trim() || 'Outro aparelho'}`;
}

export function getScreenReconnectDelayMs(attempt: number): number {
  const safeIdx = Math.max(
    0,
    Math.min(SCREEN_RECONNECT_BACKOFF_MS.length - 1, Math.floor(attempt)),
  );
  return SCREEN_RECONNECT_BACKOFF_MS[safeIdx];
}

export function isScreenRecoveryExpired(
  startedAtMs: number | null,
  nowMs: number = Date.now(),
): boolean {
  if (startedAtMs === null) return false;
  return nowMs - startedAtMs >= SCREEN_RECONNECT_WINDOW_MS;
}

export function hasVideoFrameAdvanced(params: {
  videoWidth: number;
  videoHeight: number;
  totalVideoFrames?: number;
  baselineTotalVideoFrames?: number;
  framesDecoded?: number;
  baselineFramesDecoded?: number;
  videoFrameCallbackFired?: boolean;
}): boolean {
  const {
    videoWidth,
    videoHeight,
    totalVideoFrames = 0,
    baselineTotalVideoFrames = 0,
    framesDecoded = 0,
    baselineFramesDecoded = 0,
    videoFrameCallbackFired = false,
  } = params;
  if (videoWidth <= 0 || videoHeight <= 0) return false;
  if (videoFrameCallbackFired) return true;
  if (totalVideoFrames > baselineTotalVideoFrames) return true;
  if (framesDecoded > baselineFramesDecoded) return true;
  return false;
}

export function describeDeviceControlError(code: string): string {
  const normalized = code.trim().toLowerCase();
  switch (normalized) {
    case 'front_camera':
    case 'front_camera_active':
      return 'Lanterna indisponível na câmera frontal. Inverta para a câmera traseira.';
    case 'video_inactive':
      return 'A câmera do outro aparelho não está ativa para este controle.';
    case 'single_camera':
      return 'O outro aparelho possui apenas uma câmera disponível.';
    case 'switch_failed':
      return 'Não foi possível alternar a câmera no outro aparelho.';
    case 'camera_in_use':
    case 'camera_busy':
      return 'Câmera ocupada ou bloqueada por outro aplicativo no outro aparelho.';
    case 'os_blocked':
    case 'torch_disabled_by_os':
    case 'torch_policy_blocked':
      return 'O sistema Android do outro aparelho bloqueou temporariamente o uso do flash.';
    case 'no_flash':
    case 'flash_unavailable':
    case 'torch_unavailable':
      return 'Flash indisponível na câmera selecionada ou bloqueado pelo sistema do outro aparelho.';
    case 'channel_closed':
    case 'disconnected':
      return 'Canal de controle desconectado do outro aparelho.';
    case 'timeout':
    case 'ack_timeout':
      return 'O outro aparelho não confirmou o comando da lanterna a tempo.';
    default:
      return 'Não foi possível acionar o controle no outro aparelho.';
  }
}

export function shouldAutoRetryScreenOnUnlock(params: {
  screenViewOpen: boolean;
  recoveryState: ScreenRecoveryState;
  lockKind: string;
  wasLockedDuringSession: boolean;
}): boolean {
  return (
    params.screenViewOpen &&
    params.recoveryState === 'timed_out' &&
    params.lockKind === 'unlocked' &&
    params.wasLockedDuringSession
  );
}
