import type { DeviceNotificationDoc } from '../services/roomService';
import {
  getNativePermissionStates,
  isNativeAndroid,
  requestNativeSinglePermission,
  showNativeLocalNotification,
  type AndroidPermissionStateValue,
} from './heNativeBridge';

export type LocalNotificationPermission =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

const PROMPT_DISMISSED_KEY = 'he_notif_prompt_dismissed';

function mapNativeState(
  state: AndroidPermissionStateValue | undefined,
): LocalNotificationPermission {
  if (state === 'granted') return 'granted';
  if (state === 'denied') return 'denied';
  if (state === 'prompt' || state === 'prompt-with-rationale') return 'default';
  return 'unsupported';
}

export function getNotificationPermission(): LocalNotificationPermission {
  if (isNativeAndroid()) {
    return 'default';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function getNotificationPermissionAsync(): Promise<LocalNotificationPermission> {
  if (isNativeAndroid()) {
    const states = await getNativePermissionStates();
    if (!states) return 'unsupported';
    return mapNativeState(states.notifications);
  }
  return getNotificationPermission();
}

export async function requestLocalNotificationPermission(): Promise<LocalNotificationPermission> {
  if (isNativeAndroid()) {
    const res = await requestNativeSinglePermission('notifications');
    if (!res) return 'unsupported';
    return mapNativeState(res.state);
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function isNotificationPromptDismissed(): boolean {
  try {
    return window.localStorage.getItem(PROMPT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissNotificationPrompt(): void {
  try {
    window.localStorage.setItem(PROMPT_DISMISSED_KEY, '1');
  } catch {
    // Ignorar falha de armazenamento local
  }
}

export async function showIncomingDeviceNotification(
  item: DeviceNotificationDoc,
): Promise<void> {
  const title = item.appName
    ? `Nova notificação em E · ${item.appName}`
    : 'Nova notificação em E';
  const bodyParts = [item.title, item.body]
    .map((part) => part?.trim())
    .filter(Boolean);
  const body =
    bodyParts.length > 0
      ? bodyParts.join(' — ')
      : 'O aparelho E recebeu uma notificação.';

  if (isNativeAndroid()) {
    await showNativeLocalNotification({
      title,
      body,
      tag: `he-notif-${item.id}`,
    });
    return;
  }

  if (getNotificationPermission() !== 'granted') return;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.showNotification) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `he-notif-${item.id}`,
        });
        return;
      }
    }
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `he-notif-${item.id}`,
    });
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
  } catch {
    // Silencioso caso o navegador bloqueie a exibição
  }
}
