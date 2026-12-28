import {
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  reportFirestoreError,
} from '../lib/firebase';
import {
  YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE,
  mergeYouTubeSignalTransaction,
  validateYouTubeSignalPayload,
  type MergedYouTubeSignalResult,
  type YouTubeSignalDoc,
  type YouTubeSignalPayload,
} from '../lib/youtubeHelpers';

const YOUTUBE_SIGNAL_ID = 'youtube';

export type WriteYouTubeSignalResult = MergedYouTubeSignalResult;

export class YouTubeActionSeqExhaustedError extends Error {
  constructor(message = YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE) {
    super(message);
    this.name = 'YouTubeActionSeqExhaustedError';
  }
}

function sanitizePayload(payload: YouTubeSignalPayload): YouTubeSignalPayload {
  return {
    type: payload.type,
    status: payload.status,
    fromUid: payload.fromUid,
    toUid: payload.toUid,
    originUid: payload.originUid,
    requestId: payload.requestId,
    sessionId: payload.sessionId ?? null,
    actionSeq: Math.max(0, Math.floor(payload.actionSeq)),
    videoId: payload.videoId ?? null,
    videoUrl: payload.videoUrl ?? null,
    videoTitle: payload.videoTitle ? payload.videoTitle.slice(0, 200) : null,
    promptText: payload.promptText ? payload.promptText.slice(0, 200) : null,
    positionSec: Math.max(0, payload.positionSec),
    playbackRate: payload.playbackRate,
    preferredQuality: payload.preferredQuality.slice(0, 32),
    hReady: Boolean(payload.hReady),
    eReady: Boolean(payload.eReady),
    hPlaying: Boolean(payload.hPlaying),
    ePlaying: Boolean(payload.ePlaying),
    errorCode: payload.errorCode ? payload.errorCode.slice(0, 64) : null,
    errorMessage: payload.errorMessage ? payload.errorMessage.slice(0, 300) : null,
    expiresAtMs:
      typeof payload.expiresAtMs === 'number' && Number.isFinite(payload.expiresAtMs)
        ? Math.floor(payload.expiresAtMs)
        : null,
    refTimeMs: Math.floor(payload.refTimeMs),
  };
}

export function subscribeYouTubeSignal(
  roomCode: string,
  onData: (signal: YouTubeSignalDoc | null) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/signals/${YOUTUBE_SIGNAL_ID}`;
  return onSnapshot(
    doc(db, 'rooms', roomCode, 'signals', YOUTUBE_SIGNAL_ID),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as YouTubeSignalDoc);
    },
    (error) => {
      reportFirestoreError(error, OperationType.GET, path);
      onError?.(error);
    },
  );
}

/**
 * Grava em `rooms/{roomCode}/signals/youtube` via transação Firestore:
 * - Lê o estado atual antes de escrever.
 * - Garante incremento monotônico estrito de `actionSeq` (`effectiveSeq`).
 * - Preserva `hReady`/`eReady`, `sessionId` e metadados de vídeo durante a mesma sessão.
 * - Impede que uma escrita atrasada de `ending` sobrescreva `ended`.
 * - Mantém estritamente os 24 campos e 13 estados permitidos pelas regras da Seção 11.
 */
export async function writeYouTubeSignal(
  roomCode: string,
  payload: YouTubeSignalPayload,
): Promise<WriteYouTubeSignalResult> {
  const path = `rooms/${roomCode}/signals/${YOUTUBE_SIGNAL_ID}`;
  const cleanIncoming = sanitizePayload(payload);
  const check = validateYouTubeSignalPayload(cleanIncoming);
  if (!check.ok) {
    throw new Error(check.reason);
  }

  const signalRef = doc(db, 'rooms', roomCode, 'signals', YOUTUBE_SIGNAL_ID);

  try {
    return await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(signalRef);
      const existing = snap.exists() ? (snap.data() as YouTubeSignalDoc) : null;

      const result = mergeYouTubeSignalTransaction({
        existing,
        incoming: cleanIncoming,
      });

      if (result.exhausted || result.reason === 'action_seq_exhausted') {
        throw new YouTubeActionSeqExhaustedError();
      }

      if (result.suppressedOverwrite) {
        return result;
      }

      const finalCheck = validateYouTubeSignalPayload(result.merged);
      if (!finalCheck.ok) {
        throw new Error(finalCheck.reason);
      }

      transaction.set(signalRef, {
        type: result.merged.type,
        status: result.merged.status,
        fromUid: result.merged.fromUid,
        toUid: result.merged.toUid,
        originUid: result.merged.originUid,
        requestId: result.merged.requestId,
        sessionId: result.merged.sessionId ?? null,
        actionSeq: result.effectiveSeq,
        videoId: result.merged.videoId ?? null,
        videoUrl: result.merged.videoUrl ?? null,
        videoTitle: result.merged.videoTitle ? result.merged.videoTitle.slice(0, 200) : null,
        promptText: result.merged.promptText ? result.merged.promptText.slice(0, 200) : null,
        positionSec: Math.max(0, result.merged.positionSec),
        playbackRate: result.merged.playbackRate,
        preferredQuality: result.merged.preferredQuality.slice(0, 32),
        hReady: Boolean(result.merged.hReady),
        eReady: Boolean(result.merged.eReady),
        hPlaying: Boolean(result.merged.hPlaying),
        ePlaying: Boolean(result.merged.ePlaying),
        errorCode: result.merged.errorCode ? result.merged.errorCode.slice(0, 64) : null,
        errorMessage: result.merged.errorMessage ? result.merged.errorMessage.slice(0, 300) : null,
        expiresAtMs:
          typeof result.merged.expiresAtMs === 'number' && Number.isFinite(result.merged.expiresAtMs)
            ? Math.floor(result.merged.expiresAtMs)
            : null,
        refTimeMs: Math.floor(result.merged.refTimeMs),
        updatedAt: serverTimestamp(),
      });

      return result;
    });
  } catch (error) {
    if (error instanceof YouTubeActionSeqExhaustedError) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function clearYouTubeSignalBestEffort(roomCode: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'rooms', roomCode, 'signals', YOUTUBE_SIGNAL_ID));
  } catch {
    // Limpeza auxiliar não deve travar o encerramento
  }
}
