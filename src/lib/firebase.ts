import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function reportFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo = reportFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

function sanitizeTechnicalText(raw: string): string {
  return raw
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token-oculto]')
    .replace(/(idToken|accessToken|oauthAccessToken|refreshToken)\s*[:=]\s*[^\s,;]+/gi, '$1=[oculto]')
    .trim()
    .slice(0, 180);
}

function extractStructuredErrorDetails(rawMessage: string): {
  isStructured: boolean;
  innerError: string;
} {
  const trimmed = rawMessage.trim();
  if (!trimmed.startsWith('{')) {
    return { isStructured: false, innerError: trimmed };
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      ('authInfo' in parsed || 'operationType' in parsed || 'providerInfo' in parsed)
    ) {
      const inner = typeof parsed.error === 'string' ? parsed.error : '';
      return { isStructured: true, innerError: inner };
    }
  } catch {
    if (trimmed.includes('"authInfo"') || trimmed.includes('"providerInfo"')) {
      return { isStructured: true, innerError: '' };
    }
  }
  return { isStructured: false, innerError: trimmed };
}

export function formatSafeFirebaseError(
  error: unknown,
  fallbackMessage: string,
): string {
  const errObj =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : null;
  const code =
    typeof errObj?.code === 'string' ? errObj.code.trim().toLowerCase() : '';
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : '';

  const { isStructured, innerError } = extractStructuredErrorDetails(rawMessage);
  const combined = `${code} ${innerError}`.toLowerCase();

  if (
    combined.includes('permission-denied') ||
    combined.includes('missing or insufficient permissions')
  ) {
    return `${fallbackMessage} Não foi possível concluir por falta de permissão no servidor. Confirme se as regras atualizadas do Firestore estão publicadas e se os dois aparelhos seguem pareados.`;
  }
  if (
    combined.includes('unauthenticated') ||
    combined.includes('auth/user-token-expired') ||
    combined.includes('requires-recent-login')
  ) {
    return `${fallbackMessage} Sua sessão expirou. Entre novamente.`;
  }
  if (combined.includes('failed-precondition')) {
    return `${fallbackMessage} Pré-condição não atendida no servidor (verifique se a sala está pareada e configurada corretamente).`;
  }
  if (combined.includes('aborted')) {
    return `${fallbackMessage} Conflito simultâneo ao atualizar o documento no servidor. Tente novamente.`;
  }
  if (combined.includes('deadline-exceeded')) {
    return `${fallbackMessage} Tempo limite excedido ao comunicar com o servidor.`;
  }
  if (combined.includes('not-found')) {
    return `${fallbackMessage} Sala ou documento não encontrado no servidor.`;
  }
  if (
    combined.includes('unavailable') ||
    combined.includes('offline') ||
    combined.includes('network-request-failed')
  ) {
    return `${fallbackMessage} Verifique sua conexão com a internet e tente novamente.`;
  }
  if (combined.includes('resource-exhausted') || combined.includes('quota')) {
    return `${fallbackMessage} O servidor atingiu um limite temporário. Tente novamente em instantes.`;
  }
  if (
    combined.includes('invalid-argument') ||
    combined.includes('exceeds the maximum') ||
    combined.includes('excede o limite')
  ) {
    return `${fallbackMessage} O conteúdo excede o tamanho ou formato permitido.`;
  }

  // Nunca exibir JSON interno, authInfo, UIDs, e-mails ou dados sensíveis de autenticação
  if (
    isStructured ||
    rawMessage.includes('authInfo') ||
    rawMessage.includes('providerInfo') ||
    rawMessage.includes('@') ||
    rawMessage.trim().startsWith('{')
  ) {
    return fallbackMessage;
  }

  const cleanMessage = rawMessage ? sanitizeTechnicalText(rawMessage) : '';
  if (cleanMessage && !cleanMessage.toLowerCase().includes('firebase')) {
    return `${fallbackMessage} (${cleanMessage})`;
  }
  return fallbackMessage;
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase: cliente está offline.');
    }
    // Um erro de permission-denied no caminho /test/connection confirma que o servidor está acessível.
  }
}
