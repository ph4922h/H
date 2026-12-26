import type { DeviceNotificationDoc } from '../services/roomService';

export type LocalNotificationPermission =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

const PROMPT_DISMISSED_KEY = 'he_notif_prompt_dismissed';

export function getNotificationPermission(): LocalNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestLocalNotificationPermission(): Promise<LocalNotificationPermission> {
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
  if (getNotificationPermission() !== 'granted') return;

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
