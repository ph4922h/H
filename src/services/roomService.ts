import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  reportFirestoreError,
} from '../lib/firebase';

export type DeviceRole = 'H' | 'E';

export interface UserProfileDoc {
  uid: string;
  displayName: string;
  role: DeviceRole;
  roomId: string | null;
  updatedAt?: Timestamp | null;
}

export interface PairingRoomDoc {
  roomCode: string;
  hostUid: string;
  hostName: string;
  guestUid: string | null;
  guestName: string | null;
  status: 'waiting' | 'paired';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TelemetryDoc {
  ownerUid: string;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  batteryUpdatedAt?: Timestamp | null;
  wifiName?: string | null;
  lat: number | null;
  lng: number | null;
  accuracyMeters: number | null;
  locationSharing: boolean;
  locationUpdatedAt?: Timestamp | null;
  cameraSharing: boolean;
  micSharing: boolean;
  screenSharing: boolean;
  deviceLocked?: boolean | null;
  screenOn?: boolean | null;
  lockStateUpdatedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DeviceNotificationDoc {
  id: string;
  ownerUid: string;
  appName: string;
  title: string;
  body: string;
  receivedAt?: Timestamp | null;
}

export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `HE${suffix}`;
}

export async function signInWithGoogle(): Promise<User> {
  if (Capacitor.isNativePlatform()) {
    try {
      const result = await FirebaseAuthentication.signInWithGoogle({
        skipNativeAuth: false,
      });
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      if (!idToken && !accessToken) {
        throw new Error('Credencial Google nativa vazia (verifique se google-services.json foi aplicado e se o SHA-1 do pacote br.familia.he está cadastrado no Firebase Console).');
      }
      const credential = GoogleAuthProvider.credential(idToken, accessToken);
      const cred = await signInWithCredential(auth, credential);
      return cred.user;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`Falha no login Google nativo: ${msg}`);
    }
  }
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch {
      // Continua o logout no Firebase JS SDK mesmo se o nativo falhar
    }
  }
  await signOut(auth);
}

export async function loadUserProfile(uid: string): Promise<UserProfileDoc | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<UserProfileDoc>;
    return {
      uid,
      displayName: data.displayName || 'Dispositivo',
      role: data.role === 'E' ? 'E' : 'H',
      roomId: data.roomId ?? null,
      updatedAt: data.updatedAt ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(
  uid: string,
  profile: { displayName: string; role: DeviceRole; roomId: string | null },
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = profile.displayName.trim().slice(0, 40) || 'Dispositivo';
  try {
    const existing = await getDoc(doc(db, 'users', uid));
    if (existing.exists()) {
      await updateDoc(doc(db, 'users', uid), {
        displayName: cleanName,
        role: profile.role,
        roomId: profile.roomId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: cleanName,
        role: profile.role,
        roomId: profile.roomId,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createPairingRoom(
  user: User,
  hostName: string,
): Promise<string> {
  const roomCode = generateRoomCode();
  const path = `rooms/${roomCode}`;
  const cleanHost = hostName.trim().slice(0, 40) || 'Celular H';
  try {
    await setDoc(doc(db, 'rooms', roomCode), {
      roomCode,
      hostUid: user.uid,
      hostName: cleanHost,
      guestUid: null,
      guestName: null,
      status: 'waiting',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await saveUserProfile(user.uid, {
      displayName: cleanHost,
      role: 'H',
      roomId: roomCode,
    });
    return roomCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function ensureHostRoomForUser(
  user: User,
  defaultHostName = 'Celular H',
): Promise<{ roomCode: string; recovered: boolean }> {
  const userDoc = await loadUserProfile(user.uid);
  const cleanHost = userDoc?.displayName?.trim().slice(0, 40) || defaultHostName;
  const savedRoomCode = userDoc?.roomId ? normalizeRoomCode(userDoc.roomId) : '';

  if (savedRoomCode.length >= 6) {
    const roomPath = `rooms/${savedRoomCode}`;
    try {
      const snap = await getDoc(doc(db, 'rooms', savedRoomCode));
      if (snap.exists()) {
        const data = snap.data() as Partial<PairingRoomDoc>;
        if (data.hostUid === user.uid) {
          if (userDoc?.role !== 'H' || userDoc.roomId !== savedRoomCode) {
            await saveUserProfile(user.uid, {
              displayName: cleanHost,
              role: 'H',
              roomId: savedRoomCode,
            });
          }
          return { roomCode: savedRoomCode, recovered: false };
        }
      }
      // Sala inexistente ou pertencente a outro hostUid: não apaga nem assume sala alheia; cria uma nova sala para H.
    } catch (error) {
      // Ex.: permission-denied caso o roomId antigo pertença a uma sala já pareada de terceiros.
      reportFirestoreError(error, OperationType.GET, roomPath);
    }
    const newCode = await createPairingRoom(user, cleanHost);
    return { roomCode: newCode, recovered: true };
  }

  const newCode = await createPairingRoom(user, cleanHost);
  return { roomCode: newCode, recovered: false };
}

export async function joinPairingRoom(
  user: User,
  rawCode: string,
  guestName: string,
): Promise<{ ok: true; roomCode: string } | { ok: false; message: string }> {
  const roomCode = normalizeRoomCode(rawCode);
  if (roomCode.length < 6) {
    return { ok: false, message: 'Informe um código de pareamento válido.' };
  }

  const path = `rooms/${roomCode}`;
  const cleanGuest = guestName.trim().slice(0, 40) || 'Celular E';

  try {
    const snap = await getDoc(doc(db, 'rooms', roomCode));
    if (!snap.exists()) {
      return { ok: false, message: 'Nenhuma sala encontrada com este código.' };
    }
    const data = snap.data() as PairingRoomDoc;

    if (data.hostUid === user.uid) {
      return {
        ok: false,
        message:
          'Este código pertence a esta mesma conta Google (H). Entre com a conta do celular E para parear os dois aparelhos.',
      };
    }

    if (data.status === 'paired' && data.guestUid && data.guestUid !== user.uid) {
      return {
        ok: false,
        message: 'Esta sala privada já está conectada a outro dispositivo E.',
      };
    }

    if (data.status === 'waiting') {
      await updateDoc(doc(db, 'rooms', roomCode), {
        guestUid: user.uid,
        guestName: cleanGuest,
        status: 'paired',
        updatedAt: serverTimestamp(),
      });
    }

    await saveUserProfile(user.uid, {
      displayName: cleanGuest,
      role: 'E',
      roomId: roomCode,
    });

    return { ok: true, roomCode };
  } catch (error) {
    console.error(error);
    return {
      ok: false,
      message:
        'Não foi possível entrar na sala. Verifique o código e confirme se a conta Google está verificada.',
    };
  }
}

async function deleteCollectionDocsBounded(
  pathLabel: string,
  buildQuery: () => ReturnType<typeof query>,
  maxBatches = 5,
): Promise<void> {
  const validIdRegex = /^[a-zA-Z0-9_-]{1,128}$/;
  for (let batch = 0; batch < maxBatches; batch++) {
    const snap = await getDocs(buildQuery());
    if (snap.empty) break;
    await Promise.allSettled(
      snap.docs
        .filter((docSnap) => validIdRegex.test(docSnap.id))
        .map((docSnap) => deleteDoc(docSnap.ref)),
    );
    if (snap.size < 100) break;
  }
  void pathLabel;
}

export async function cleanupRoomSessionData(roomCode: string): Promise<void> {
  const safeCode = normalizeRoomCode(roomCode);
  if (safeCode.length < 6) return;

  // Executar limpeza enquanto o usuário ainda é membro da sala (hostUid ou guestUid),
  // conforme exigido por isRoomMember(roomId) em firestore.rules.
  const tasks: Promise<unknown>[] = [
    deleteCollectionDocsBounded(
      `rooms/${safeCode}/signals/call/candidates`,
      () =>
        query(
          collection(db, 'rooms', safeCode, 'signals', 'call', 'candidates'),
          limit(100),
        ),
    ),
    deleteCollectionDocsBounded(
      `rooms/${safeCode}/signals/screen/candidates`,
      () =>
        query(
          collection(db, 'rooms', safeCode, 'signals', 'screen', 'candidates'),
          limit(100),
        ),
    ),
    deleteCollectionDocsBounded(
      `rooms/${safeCode}/notifications`,
      () =>
        query(
          collection(db, 'rooms', safeCode, 'notifications'),
          limit(100),
        ),
    ),
    deleteDoc(doc(db, 'rooms', safeCode, 'state', 'telemetry')),
    deleteDoc(doc(db, 'rooms', safeCode, 'signals', 'call')),
    deleteDoc(doc(db, 'rooms', safeCode, 'signals', 'screen')),
    deleteDoc(doc(db, 'rooms', safeCode, 'signals', 'message')),
    deleteDoc(doc(db, 'rooms', safeCode, 'signals', 'youtube')),
  ];

  const results = await Promise.allSettled(tasks);
  results.forEach((res) => {
    if (res.status === 'rejected') {
      reportFirestoreError(
        res.reason,
        OperationType.DELETE,
        `rooms/${safeCode}`,
      );
    }
  });
}

export async function unpairRoom(
  roomCode: string,
  currentUid: string,
): Promise<void> {
  const path = `rooms/${roomCode}`;
  try {
    // Limpa telemetry, signals, candidates ('call' e 'screen') e notifications ANTES
    // de remover guestUid da sala, garantindo isRoomMember(roomId) nas regras.
    await cleanupRoomSessionData(roomCode);

    await updateDoc(doc(db, 'rooms', roomCode), {
      guestUid: null,
      guestName: null,
      status: 'waiting',
      updatedAt: serverTimestamp(),
    });
    const profile = await loadUserProfile(currentUid);
    if (profile && profile.role === 'E') {
      await saveUserProfile(currentUid, {
        displayName: profile.displayName,
        role: 'E',
        roomId: null,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function publishTelemetryFromE(
  roomCode: string,
  guestUid: string,
  telemetry: Omit<TelemetryDoc, 'ownerUid' | 'updatedAt' | 'batteryUpdatedAt' | 'locationUpdatedAt'> & {
    updateBatteryTime?: boolean;
    updateLocationTime?: boolean;
  },
): Promise<void> {
  const path = `rooms/${roomCode}/state/telemetry`;
  const ref = doc(db, 'rooms', roomCode, 'state', 'telemetry');

  const payload: Record<string, unknown> = {
    ownerUid: guestUid,
    batteryPercent:
      typeof telemetry.batteryPercent === 'number'
        ? Math.max(0, Math.min(100, Math.round(telemetry.batteryPercent)))
        : null,
    batteryCharging:
      typeof telemetry.batteryCharging === 'boolean'
        ? telemetry.batteryCharging
        : null,
    wifiName:
      typeof telemetry.wifiName === 'string' && telemetry.wifiName.trim()
        ? telemetry.wifiName.trim().slice(0, 64)
        : null,
    lat:
      typeof telemetry.lat === 'number'
        ? Math.max(-90, Math.min(90, telemetry.lat))
        : null,
    lng:
      typeof telemetry.lng === 'number'
        ? Math.max(-180, Math.min(180, telemetry.lng))
        : null,
    accuracyMeters:
      typeof telemetry.accuracyMeters === 'number'
        ? Math.max(0, Math.min(50000, Math.round(telemetry.accuracyMeters)))
        : null,
    locationSharing: Boolean(telemetry.locationSharing),
    cameraSharing: Boolean(telemetry.cameraSharing),
    micSharing: Boolean(telemetry.micSharing),
    screenSharing: Boolean(telemetry.screenSharing),
    updatedAt: serverTimestamp(),
  };

  if (telemetry.updateBatteryTime) {
    payload.batteryUpdatedAt = serverTimestamp();
  }
  if (telemetry.updateLocationTime) {
    payload.locationUpdatedAt = serverTimestamp();
  }

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        batteryUpdatedAt: telemetry.updateBatteryTime ? serverTimestamp() : null,
        locationUpdatedAt: telemetry.updateLocationTime ? serverTimestamp() : null,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeRoom(
  roomCode: string,
  onData: (room: PairingRoomDoc | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}`;
  return onSnapshot(
    doc(db, 'rooms', roomCode),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as PairingRoomDoc);
    },
    (error) => {
      reportFirestoreError(error, OperationType.GET, path);
      onError?.(error);
    },
  );
}


export async function fetchTelemetryFromServer(
  roomCode: string,
): Promise<TelemetryDoc | null> {
  const path = `rooms/${roomCode}/state/telemetry`;
  try {
    const snap = await getDocFromServer(doc(db, 'rooms', roomCode, 'state', 'telemetry'));
    if (!snap.exists()) {
      return null;
    }
    return snap.data() as TelemetryDoc;
  } catch (error) {
    reportFirestoreError(error, OperationType.GET, path);
    throw error;
  }
}

export function subscribeTelemetry(
  roomCode: string,
  onData: (telemetry: TelemetryDoc | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/state/telemetry`;
  return onSnapshot(
    doc(db, 'rooms', roomCode, 'state', 'telemetry'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as TelemetryDoc);
    },
    (error) => {
      reportFirestoreError(error, OperationType.GET, path);
      onError?.(error);
    },
  );
}

export function subscribeNotifications(
  roomCode: string,
  onData: (items: DeviceNotificationDoc[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `rooms/${roomCode}/notifications`;
  const q = query(
    collection(db, 'rooms', roomCode, 'notifications'),
    orderBy('receivedAt', 'desc'),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DeviceNotificationDoc[] = snap.docs.map((docSnap) => {
        const data = docSnap.data() as Omit<DeviceNotificationDoc, 'id'>;
        return {
          id: docSnap.id,
          ownerUid: data.ownerUid,
          appName: data.appName,
          title: data.title,
          body: data.body,
          receivedAt: data.receivedAt ?? null,
        };
      });
      onData(items);
    },
    (error) => {
      reportFirestoreError(error, OperationType.LIST, path);
      onError?.(error);
    },
  );
}

export async function deleteNotificationItem(
  roomCode: string,
  notificationId: string,
): Promise<void> {
  const path = `rooms/${roomCode}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomCode, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteNotificationItems(
  roomCode: string,
  notificationIds: string[],
): Promise<void> {
  const uniqueIds = Array.from(new Set(notificationIds.filter((id) => id.trim().length > 0)));
  if (uniqueIds.length === 0) return;
  const path = `rooms/${roomCode}/notifications`;
  const CHUNK_SIZE = 400;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      for (const notificationId of chunk) {
        batch.delete(doc(db, 'rooms', roomCode, 'notifications', notificationId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function formatFirestoreTimestamp(ts?: Timestamp | null): string {
  if (!ts) return '—';
  try {
    const date = ts.toDate();
    return new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}
