import type { DeviceNotificationDoc } from '../services/roomService';

const BLOCKED_APPS_STORAGE_PREFIX = 'he_blocked_notif_apps_v1:';
const SEEN_STATE_STORAGE_PREFIX = 'he_seen_notif_state_v1:';
const MAX_SEEN_IDS = 300;

export interface SeenNotificationState {
  seenIds: string[];
  lastSeenMs: number;
}

export function normalizeAppKey(appName: string | null | undefined): string {
  const cleaned = (appName ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return cleaned || 'outro';
}

export function resolveAppDisplayName(appName: string | null | undefined): string {
  const cleaned = (appName ?? '').trim().replace(/\s+/g, ' ');
  return cleaned || 'Outro';
}

export function isNotificationAppBlocked(
  appName: string | null | undefined,
  blockedApps: readonly string[],
): boolean {
  if (blockedApps.length === 0) return false;
  const target = normalizeAppKey(appName);
  return blockedApps.some((entry) => normalizeAppKey(entry) === target);
}

export function addBlockedNotificationApp(
  blockedApps: readonly string[],
  appName: string | null | undefined,
): string[] {
  const display = resolveAppDisplayName(appName);
  const key = normalizeAppKey(display);
  if (blockedApps.some((entry) => normalizeAppKey(entry) === key)) {
    return [...blockedApps];
  }
  return [...blockedApps, display].sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }),
  );
}

export function removeBlockedNotificationApp(
  blockedApps: readonly string[],
  appName: string | null | undefined,
): string[] {
  const key = normalizeAppKey(appName);
  return blockedApps.filter((entry) => normalizeAppKey(entry) !== key);
}

export function partitionNotifications(
  items: readonly DeviceNotificationDoc[],
  blockedApps: readonly string[],
): {
  visible: DeviceNotificationDoc[];
  silenced: DeviceNotificationDoc[];
} {
  if (blockedApps.length === 0) {
    return { visible: [...items], silenced: [] };
  }
  const visible: DeviceNotificationDoc[] = [];
  const silenced: DeviceNotificationDoc[] = [];
  for (const item of items) {
    if (isNotificationAppBlocked(item.appName, blockedApps)) {
      silenced.push(item);
    } else {
      visible.push(item);
    }
  }
  return { visible, silenced };
}

export function getNotificationTimestampMs(item: DeviceNotificationDoc): number {
  const raw = item.receivedAt as
    | { toMillis?: () => number; seconds?: number; nanoseconds?: number }
    | number
    | null
    | undefined;
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') {
      const ms = raw.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) {
      const nanos = typeof raw.nanoseconds === 'number' ? raw.nanoseconds : 0;
      return raw.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

export function countUnreadNotifications(
  visibleItems: readonly DeviceNotificationDoc[],
  seenState: SeenNotificationState | null,
): number {
  if (!seenState || visibleItems.length === 0) return 0;
  const seenSet = new Set(seenState.seenIds);
  const overflowed = seenState.seenIds.length >= MAX_SEEN_IDS;
  let unread = 0;
  for (const item of visibleItems) {
    if (seenSet.has(item.id)) continue;
    if (overflowed && seenState.lastSeenMs > 0) {
      const ts = getNotificationTimestampMs(item);
      if (ts > 0 && ts <= seenState.lastSeenMs) {
        continue;
      }
    }
    unread += 1;
  }
  return unread;
}

export function markNotificationsAsSeen(
  visibleItems: readonly DeviceNotificationDoc[],
  prevState: SeenNotificationState | null,
): SeenNotificationState {
  const nextIds: string[] = [];
  const added = new Set<string>();
  let maxMs = prevState?.lastSeenMs ?? 0;

  for (const item of visibleItems) {
    if (!added.has(item.id)) {
      added.add(item.id);
      nextIds.push(item.id);
    }
    const ts = getNotificationTimestampMs(item);
    if (ts > maxMs) maxMs = ts;
  }

  if (prevState) {
    for (const id of prevState.seenIds) {
      if (nextIds.length >= MAX_SEEN_IDS) break;
      if (!added.has(id)) {
        added.add(id);
        nextIds.push(id);
      }
    }
  }

  return {
    seenIds: nextIds.slice(0, MAX_SEEN_IDS),
    lastSeenMs: maxMs,
  };
}

export function loadBlockedNotificationApps(roomCode: string | null): string[] {
  if (!roomCode || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${BLOCKED_APPS_STORAGE_PREFIX}${roomCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deduped: string[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'string') continue;
      const display = resolveAppDisplayName(entry);
      const key = normalizeAppKey(display);
      if (!deduped.some((existing) => normalizeAppKey(existing) === key)) {
        deduped.push(display);
      }
    }
    return deduped;
  } catch {
    return [];
  }
}

export function saveBlockedNotificationApps(
  roomCode: string | null,
  apps: readonly string[],
): void {
  if (!roomCode || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${BLOCKED_APPS_STORAGE_PREFIX}${roomCode}`,
      JSON.stringify(apps),
    );
  } catch {
    // ignore storage errors
  }
}

export function loadSeenNotificationState(
  roomCode: string | null,
): SeenNotificationState | null {
  if (!roomCode || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${SEEN_STATE_STORAGE_PREFIX}${roomCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SeenNotificationState>;
    if (!parsed || !Array.isArray(parsed.seenIds)) return null;
    const seenIds = parsed.seenIds
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
      .slice(0, MAX_SEEN_IDS);
    const lastSeenMs =
      typeof parsed.lastSeenMs === 'number' && Number.isFinite(parsed.lastSeenMs)
        ? parsed.lastSeenMs
        : 0;
    return { seenIds, lastSeenMs };
  } catch {
    return null;
  }
}

export function saveSeenNotificationState(
  roomCode: string | null,
  state: SeenNotificationState | null,
): void {
  if (!roomCode || typeof window === 'undefined') return;
  try {
    if (!state) {
      window.localStorage.removeItem(`${SEEN_STATE_STORAGE_PREFIX}${roomCode}`);
      return;
    }
    window.localStorage.setItem(
      `${SEEN_STATE_STORAGE_PREFIX}${roomCode}`,
      JSON.stringify({
        seenIds: state.seenIds.slice(0, MAX_SEEN_IDS),
        lastSeenMs: state.lastSeenMs,
      }),
    );
  } catch {
    // ignore storage errors
  }
}
