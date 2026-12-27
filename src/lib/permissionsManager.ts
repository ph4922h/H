import {
  getNativePermissionStates,
  isNativeAndroid,
  requestNativeSinglePermission,
  type AndroidPermissionStateValue,
  type AndroidRuntimePermissionKey,
  type HePermissionStatesResult,
} from './heNativeBridge';

export type PermissionActionContext =
  | 'startup'
  | 'camera_recvonly'
  | 'camera_sendrecv'
  | 'mic_recvonly'
  | 'mic_sendrecv'
  | 'screen_view'
  | 'gps_view';

export interface PermissionGuidanceInfo {
  permission: AndroidRuntimePermissionKey;
  title: string;
  description: string;
  settingsTarget: 'app' | 'notifications';
  permanentlyDenied: boolean;
}

export interface SequentialPermissionCheckResult {
  granted: boolean;
  blockedPermission?: AndroidRuntimePermissionKey;
  permanentlyDenied?: boolean;
  guidance?: PermissionGuidanceInfo;
}

const LAST_VERSION_CODE_KEY = 'he_last_native_version_code';

export function getRequiredPermissionsForAction(
  action: PermissionActionContext,
): AndroidRuntimePermissionKey[] {
  switch (action) {
    case 'startup':
      return ['notifications'];
    case 'camera_sendrecv':
      return ['microphone', 'camera'];
    case 'mic_sendrecv':
      return ['microphone'];
    case 'camera_recvonly':
    case 'mic_recvonly':
    case 'screen_view':
    case 'gps_view':
    default:
      return [];
  }
}

export function buildPermissionGuidanceCopy(
  permission: AndroidRuntimePermissionKey,
  permanentlyDenied: boolean,
): PermissionGuidanceInfo {
  if (permission === 'notifications') {
    return {
      permission,
      title: 'Permitir notificações em H',
      description: permanentlyDenied
        ? 'As notificações deste aplicativo estão bloqueadas no Android. Abra as Configurações do app para ativar os avisos recebidos do outro aparelho.'
        : 'Permita notificações para receber alertas neste aparelho sempre que o outro aparelho encaminhar uma nova notificação.',
      settingsTarget: 'notifications',
      permanentlyDenied,
    };
  }

  if (permission === 'microphone') {
    return {
      permission,
      title: 'Permitir microfone em H',
      description: permanentlyDenied
        ? 'A permissão de microfone foi negada permanentemente no Android. Abra as Configurações do aplicativo para permitir chamadas de duas vias.'
        : 'O modo de duas vias precisa do microfone local para enviar sua voz ao outro aparelho.',
      settingsTarget: 'app',
      permanentlyDenied,
    };
  }

  return {
    permission,
    title: 'Permitir câmera em H',
    description: permanentlyDenied
      ? 'A permissão de câmera foi negada permanentemente no Android. Abra as Configurações do aplicativo para iniciar chamada de vídeo em duas vias.'
      : 'A chamada de vídeo em duas vias precisa da câmera local para transmitir sua imagem ao outro aparelho.',
    settingsTarget: 'app',
    permanentlyDenied,
  };
}

export function hasVersionChangedForPermissionRecheck(
  currentVersionCode: number | null,
  storedVersionCode: string | null,
): boolean {
  if (currentVersionCode === null || !Number.isFinite(currentVersionCode)) {
    return false;
  }
  return storedVersionCode !== String(currentVersionCode);
}

export function markNativeVersionChecked(versionCode: number): void {
  try {
    window.localStorage.setItem(LAST_VERSION_CODE_KEY, String(versionCode));
  } catch {
    // Ignorar falha de armazenamento local
  }
}

export function getStoredNativeVersionCode(): string | null {
  try {
    return window.localStorage.getItem(LAST_VERSION_CODE_KEY);
  } catch {
    return null;
  }
}

export async function evaluateSequentialPermissionsWithReader(params: {
  required: AndroidRuntimePermissionKey[];
  readStates: () => Promise<Pick<
    HePermissionStatesResult,
    'notifications' | 'camera' | 'microphone'
  > | null>;
  requestOne: (
    permission: AndroidRuntimePermissionKey,
  ) => Promise<{ state: AndroidPermissionStateValue; granted: boolean; permanentlyDenied: boolean } | null>;
}): Promise<SequentialPermissionCheckResult> {
  const { required, readStates, requestOne } = params;
  if (required.length === 0) {
    return { granted: true };
  }

  const currentStates = await readStates();
  if (!currentStates) {
    return { granted: true };
  }

  for (const perm of required) {
    const state = currentStates[perm];
    if (state === 'granted') {
      continue;
    }
    if (state === 'denied') {
      return {
        granted: false,
        blockedPermission: perm,
        permanentlyDenied: true,
        guidance: buildPermissionGuidanceCopy(perm, true),
      };
    }

    const result = await requestOne(perm);
    if (!result || !result.granted) {
      const permDenied = Boolean(result?.permanentlyDenied || result?.state === 'denied');
      return {
        granted: false,
        blockedPermission: perm,
        permanentlyDenied: permDenied,
        guidance: buildPermissionGuidanceCopy(perm, permDenied),
      };
    }
  }

  return { granted: true };
}

export async function ensureSequentialPermissions(
  action: PermissionActionContext,
): Promise<SequentialPermissionCheckResult> {
  const required = getRequiredPermissionsForAction(action);
  if (required.length === 0 || !isNativeAndroid()) {
    return { granted: true };
  }

  return evaluateSequentialPermissionsWithReader({
    required,
    readStates: getNativePermissionStates,
    requestOne: requestNativeSinglePermission,
  });
}
