import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  reportFirestoreError,
} from '../lib/firebase';

export type SignalChannel = 'call' | 'screen' | 'message';
export type SignalType = 'audio_call' | 'video_call' | 'screen_share' | 'screen_message';
export type SignalStatus = 'idle' | 'ringing' | 'accepted' | 'rejected' | 'ended';

export interface SignalDoc {
  type: SignalType;
  status: SignalStatus;
  fromUid: string;
  toUid: string;
  messageText?: string | null;
  offerSdp?: string | null;
  answerSdp?: string | null;
  updatedAt?: Timestamp | null;
}

/**
 * Servidores STUN públicos gratuitos do Google para negociação WebRTC direta P2P.
 * Para redes móveis 4G/5G muito restritivas (CGNAT), adicione um TURN gratuito
 * (ex.: Cloudflare Realtime TURN ou Metered Open Relay) nesta lista.
 */
export const DEFAULT_RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
      ],
    },
  ],
};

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
  channel: SignalChannel,
): Promise<void> {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  try {
    const q = query(
      collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
      limit(100),
    );
    const snap = await getDocs(q);
    await Promise.all(snap.docs.map((item) => deleteDoc(item.ref)));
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
  try {
    await setDoc(doc(db, 'rooms', roomCode, 'signals', channel), {
      type: payload.type,
      status: payload.status,
      fromUid: payload.fromUid,
      toUid: payload.toUid,
      messageText: payload.messageText ? payload.messageText.slice(0, 280) : null,
      offerSdp: payload.offerSdp ?? null,
      answerSdp: payload.answerSdp ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addIceCandidate(
  roomCode: string,
  channel: SignalChannel,
  fromUid: string,
  candidate: RTCIceCandidate,
): Promise<void> {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  try {
    await addDoc(
      collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
      {
        fromUid,
        candidate: candidate.candidate.slice(0, 2048),
        sdpMid: candidate.sdpMid ? candidate.sdpMid.slice(0, 64) : null,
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
  channel: SignalChannel,
  myUid: string,
  onCandidate: (candidate: RTCIceCandidateInit) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/signals/${channel}/candidates`;
  const q = query(
    collection(db, 'rooms', roomCode, 'signals', channel, 'candidates'),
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
        if (data.fromUid === myUid) return;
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
