import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  reportFirestoreError,
} from '../lib/firebase';
import {
  MESSAGE_CHUNK_MAX_BYTES,
  buildRtcConfiguration,
  splitMessageIntoUtf8Chunks,
  utf8ByteLength,
  validateCandidatePayload,
  validateSignalPayload,
} from '../lib/rtcHelpers';

export type SignalChannel = 'call' | 'screen' | 'message';
export type SignalType = 'audio_call' | 'video_call' | 'screen_share' | 'screen_message';
export type SignalStatus = 'idle' | 'ringing' | 'accepted' | 'rejected' | 'ended';

export interface SignalDoc {
  type: SignalType;
  status: SignalStatus;
  fromUid: string;
  toUid: string;
  messageText?: string | null;
  messageId?: string | null;
  chunkCount?: number | null;
  offerSdp?: string | null;
  answerSdp?: string | null;
  updatedAt?: Timestamp | null;
}

/**
 * Servidores STUN públicos gratuitos do Google para negociação WebRTC direta P2P.
 * Para redes móveis 4G/5G restritivas (CGNAT), configure as variáveis opcionais:
 * VITE_TURN_URL, VITE_TURN_USERNAME e VITE_TURN_CREDENTIAL (via Secrets/env).
 */
export const DEFAULT_RTC_CONFIGURATION: RTCConfiguration = buildRtcConfiguration({
  turnUrl: import.meta.env.VITE_TURN_URL as string | undefined,
  turnUsername: import.meta.env.VITE_TURN_USERNAME as string | undefined,
  turnCredential: import.meta.env.VITE_TURN_CREDENTIAL as string | undefined,
});

export function subscribeSignal(
  roomCode: string,
  channel: SignalChannel,
  onData: (signal: SignalDoc | null) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/signals/${channel}`;
  return onSnapshot(
    doc(db, 'rooms', roomCode, 'signals', channel),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as SignalDoc);
    },
    (error) => {
      reportFirestoreError(error, OperationType.GET, path);
      onError?.(error);
    },
  );
}

export async function clearCandidates(
  roomCode: string,
  channel: Extract<SignalChannel, 'call' | 'screen'>,
  maxBatches = 5,
): Promise<void> {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  try {
    for (let batch = 0; batch < maxBatches; batch++) {
      const q = query(
        collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
        limit(100),
      );
      const snap = await getDocs(q);
      if (snap.empty) break;
      await Promise.allSettled(snap.docs.map((item) => deleteDoc(item.ref)));
      if (snap.size < 100) break;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function writeSignal(
  roomCode: string,
  channel: SignalChannel,
  payload: Omit<SignalDoc, 'updatedAt'>,
): Promise<void> {
  const path = `rooms/${roomCode}/signals/${channel}`;
  const trimmedMessage =
    typeof payload.messageText === 'string' ? payload.messageText.trim() : null;

  const check = validateSignalPayload({
    messageText: trimmedMessage,
    offerSdp: payload.offerSdp ?? null,
    answerSdp: payload.answerSdp ?? null,
  });
  if (!check.ok) {
    throw new Error(check.reason);
  }

  try {
    const docData: Record<string, unknown> = {
      type: payload.type,
      status: payload.status,
      fromUid: payload.fromUid,
      toUid: payload.toUid,
      messageText: trimmedMessage || null,
      offerSdp: payload.offerSdp ?? null,
      answerSdp: payload.answerSdp ?? null,
      updatedAt: serverTimestamp(),
    };
    if (payload.messageId) {
      docData.messageId = payload.messageId;
    }
    if (typeof payload.chunkCount === 'number' && payload.chunkCount > 0) {
      docData.chunkCount = payload.chunkCount;
    }
    await setDoc(doc(db, 'rooms', roomCode, 'signals', channel), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearMessageChunksBestEffort(
  roomCode: string,
  messageId?: string | null,
  maxBatches = 120,
): Promise<void> {
  try {
    const chunksCol = collection(db, 'rooms', roomCode, 'signals', 'message', 'chunks');
    for (let batch = 0; batch < maxBatches; batch++) {
      const q = messageId
        ? query(chunksCol, where('messageId', '==', messageId), limit(100))
        : query(chunksCol, limit(100));
      const snap = await getDocs(q);
      if (snap.empty) break;
      await Promise.allSettled(snap.docs.map((item) => deleteDoc(item.ref)));
      if (snap.size < 100) break;
    }
  } catch {
    // Limpeza auxiliar não deve impedir o fluxo principal de mensagens
  }
}

/**
 * Envia mensagens sem limite artificial de caracteres:
 * - Se couber em um único documento (<= 180 KB UTF-8), grava direto em signals/message.
 * - Caso contrário, fragmenta por bytes UTF-8 (sem quebrar emojis) na subcoleção
 *   signals/message/chunks em lotes pequenos e publica o sinal ringing somente ao final.
 */
export async function sendScreenMessage(
  roomCode: string,
  fromUid: string,
  toUid: string,
  rawText: string,
): Promise<{ messageId: string | null; chunkCount: number }> {
  const cleaned = rawText.trim();
  if (!cleaned) {
    throw new Error('Digite uma mensagem antes de enviar.');
  }

  if (utf8ByteLength(cleaned) <= MESSAGE_CHUNK_MAX_BYTES) {
    await writeSignal(roomCode, 'message', {
      type: 'screen_message',
      status: 'ringing',
      fromUid,
      toUid,
      messageText: cleaned,
      offerSdp: null,
      answerSdp: null,
    });
    return { messageId: null, chunkCount: 1 };
  }

  const chunks = splitMessageIntoUtf8Chunks(cleaned, MESSAGE_CHUNK_MAX_BYTES);
  const rand = Math.random().toString(36).slice(2, 10);
  const messageId = `m_${Date.now()}_${rand}`;
  const path = `rooms/${roomCode}/signals/message/chunks`;

  await clearMessageChunksBestEffort(roomCode);

  // Grava em pequenos lotes sequenciais para manter baixo consumo de memória/rede
  const batchSize = 5;
  try {
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      await Promise.all(
        slice.map((text, offset) => {
          const index = i + offset;
          const chunkId = `${messageId}_${String(index).padStart(6, '0')}`;
          return setDoc(
            doc(db, 'rooms', roomCode, 'signals', 'message', 'chunks', chunkId),
            {
              fromUid,
              messageId,
              index,
              total: chunks.length,
              text,
              createdAt: serverTimestamp(),
            },
          );
        }),
      );
    }
  } catch (error) {
    await clearMessageChunksBestEffort(roomCode, messageId);
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  try {
    await writeSignal(roomCode, 'message', {
      type: 'screen_message',
      status: 'ringing',
      fromUid,
      toUid,
      messageText: null,
      messageId,
      chunkCount: chunks.length,
      offerSdp: null,
      answerSdp: null,
    });
  } catch (error) {
    await clearMessageChunksBestEffort(roomCode, messageId);
    throw error;
  }

  return { messageId, chunkCount: chunks.length };
}

export async function addIceCandidate(
  roomCode: string,
  channel: Extract<SignalChannel, 'call' | 'screen'>,
  fromUid: string,
  candidate: RTCIceCandidate,
): Promise<void> {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  const check = validateCandidatePayload({
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid,
    sdpMLineIndex: candidate.sdpMLineIndex,
  });
  if (!check.ok) {
    // Candidato vazio (end-of-candidates) ou fora do limite não é gravado no Firestore
    return;
  }

  try {
    await addDoc(
      collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
      {
        fromUid,
        candidate: candidate.candidate,
        sdpMid: candidate.sdpMid ?? null,
        sdpMLineIndex:
          typeof candidate.sdpMLineIndex === 'number'
            ? candidate.sdpMLineIndex
            : null,
        createdAt: serverTimestamp(),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeRemoteCandidates(
  roomCode: string,
  channel: Extract<SignalChannel, 'call' | 'screen'>,
  myUid: string,
  onCandidate: (candidate: RTCIceCandidateInit) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  // Índice automático de campo único (createdAt asc) — compatível com firestore.rules sem índice composto.
  const q = query(
    collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
    orderBy('createdAt', 'asc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      snap.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const data = change.doc.data() as {
          fromUid: string;
          candidate: string;
          sdpMid?: string | null;
          sdpMLineIndex?: number | null;
        };
        if (data.fromUid === myUid || !data.candidate) return;
        onCandidate({
          candidate: data.candidate,
          sdpMid: data.sdpMid ?? undefined,
          sdpMLineIndex: data.sdpMLineIndex ?? undefined,
        });
      });
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, path);
      onError?.(error);
    },
  );
}
