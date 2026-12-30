import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  addBlockedNotificationApp,
  countUnreadNotifications,
  isNotificationAppBlocked,
  markNotificationsAsSeen,
  partitionNotifications,
  removeBlockedNotificationApp,
} from '../src/lib/blockedNotifications';
import type { DeviceNotificationDoc } from '../src/services/roomService';

function makeNotif(
  id: string,
  appName: string,
  title: string,
  ms: number,
): DeviceNotificationDoc {
  return {
    id,
    ownerUid: 'e-uid',
    appName,
    title,
    body: `Mensagem ${id}`,
    receivedAt: {
      toMillis: () => ms,
      seconds: Math.floor(ms / 1000),
      nanoseconds: 0,
    } as DeviceNotificationDoc['receivedAt'],
  };
}

describe('notificações bloqueadas e contador de não lidas', () => {
  it('bloqueia e desbloqueia apps ignorando maiúsculas e espaços extras', () => {
    let blocked: string[] = [];
    blocked = addBlockedNotificationApp(blocked, '  Email  ');
    blocked = addBlockedNotificationApp(blocked, 'email');
    assert.deepEqual(blocked, ['Email']);
    assert.equal(isNotificationAppBlocked('EMAIL', blocked), true);
    assert.equal(isNotificationAppBlocked('WhatsApp', blocked), false);

    blocked = removeBlockedNotificationApp(blocked, 'eMaIl');
    assert.deepEqual(blocked, []);
    assert.equal(isNotificationAppBlocked('Email', blocked), false);
  });

  it('separa notificações visíveis das silenciadas ao bloquear um tipo', () => {
    const items = [
      makeNotif('1', 'Email', 'Fatura', 1000),
      makeNotif('2', 'WhatsApp', 'Oi', 2000),
      makeNotif('3', 'email', 'Promoção', 3000),
    ];
    const { visible, silenced } = partitionNotifications(items, ['Email']);
    assert.deepEqual(visible.map((i) => i.id), ['2']);
    assert.deepEqual(silenced.map((i) => i.id), ['1', '3']);
  });

  it('conta apenas notificações recentes não lidas e zera após visualizar', () => {
    const initial = [
      makeNotif('1', 'WhatsApp', 'Oi', 1000),
      makeNotif('2', 'Email', 'Aviso', 2000),
    ];
    // Inicialização sem histórico salvo não deve inflar o badge
    assert.equal(countUnreadNotifications(initial, null), 0);

    const seenAfterFirstOpen = markNotificationsAsSeen(initial, null);
    assert.equal(countUnreadNotifications(initial, seenAfterFirstOpen), 0);

    // Nova notificação chega enquanto o usuário está fora da aba
    const withNew = [
      makeNotif('3', 'Telegram', 'Nova mensagem', 3000),
      ...initial,
    ];
    assert.equal(countUnreadNotifications(withNew, seenAfterFirstOpen), 1);

    // Ao bloquear o app da nova mensagem, ela sai do contador imediatamente
    const { visible } = partitionNotifications(withNew, ['Telegram']);
    assert.equal(countUnreadNotifications(visible, seenAfterFirstOpen), 0);

    // Ao abrir e sair de notificações, contador volta a zero
    const seenAfterViewing = markNotificationsAsSeen(withNew, seenAfterFirstOpen);
    assert.equal(countUnreadNotifications(withNew, seenAfterViewing), 0);
  });

  it('expõe ícone de bloqueio, aba circular de bloqueadas e badge de não lidas na UI', () => {
    const appSrc = readFileSync('/tmp/work_h/src/App.tsx', 'utf-8');
    const modalSrc = readFileSync('/tmp/work_h/src/components/SimpleActionModals.tsx', 'utf-8');

    assert.match(appSrc, /data-testid="notif_unread_badge"/);
    assert.match(appSrc, /data-testid="blocked_notifications_button"/);
    assert.match(appSrc, /data-testid="blocked_notifications_button"[\s\S]{0,600}rounded-xl/);
    assert.match(appSrc, /clear_all_notifications_button/);
    assert.match(appSrc, /clear_blocked_notifications_button/);
    assert.match(appSrc, /truncate whitespace-nowrap/);
    assert.match(appSrc, /isNotificationAppBlocked\(item\.appName, blockedNotifAppsRef\.current\)/);
    assert.match(appSrc, /data-testid="persistent_audio_call_element"/);
    assert.match(appSrc, /setNativeBackgroundAudioState/);

    assert.match(modalSrc, /data-testid="notif_block_button"/);
    assert.match(modalSrc, /export function BlockedNotificationsBody/);
    assert.match(modalSrc, /useExternalAudioElement/);
  });

  it('configura serviço foreground de áudio em segundo plano seguro para Android 14+', () => {
    const permsSrc = readFileSync('/tmp/work_h/.github/scripts/configure-android-permissions.py', 'utf-8');
    const nativeSrc = readFileSync('/tmp/work_h/.github/scripts/configure-he-native.py', 'utf-8');

    assert.match(permsSrc, /android\.permission\.FOREGROUND_SERVICE/);
    assert.match(permsSrc, /android\.permission\.FOREGROUND_SERVICE_MEDIA_PLAYBACK/);
    assert.match(permsSrc, /android\.permission\.FOREGROUND_SERVICE_MICROPHONE/);
    assert.match(permsSrc, /android\.permission\.WAKE_LOCK/);
    assert.match(permsSrc, /\.HeAudioCallService/);

    assert.match(nativeSrc, /TARGET_VERSION_CODE = 37/);
    assert.match(nativeSrc, /TARGET_VERSION_NAME = "1\.4\.14"/);
    assert.match(nativeSrc, /youtubeCaptionsBtn/);
    assert.match(nativeSrc, /__heYtSetCaptions/);
    assert.match(nativeSrc, /class HeAudioCallService extends Service/);
    assert.match(nativeSrc, /FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK/);
    assert.match(nativeSrc, /FOREGROUND_SERVICE_TYPE_MICROPHONE/);
    assert.match(nativeSrc, /setBackgroundAudioState/);
    assert.match(nativeSrc, /isBackgroundAudioEnabled\(\)/);
    assert.match(nativeSrc, /PARTIAL_WAKE_LOCK/);
  });
});
