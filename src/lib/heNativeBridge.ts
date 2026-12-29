import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export type AndroidRuntimePermissionKey = 'notifications' | 'camera' | 'microphone';

export type AndroidPermissionStateValue =
  | 'granted'
  | 'prompt'
  | 'prompt-with-rationale'
  | 'denied'
  | 'unsupported';

export interface HePermissionStatesResult {
  notifications: AndroidPermissionStateValue;
  camera: AndroidPermissionStateValue;
  microphone: AndroidPermissionStateValue;
  notificationsEnabledBySystem: boolean;
  sdkInt: number;
}

export interface HeSinglePermissionResult {
  permission: AndroidRuntimePermissionKey;
  state: AndroidPermissionStateValue;
  granted: boolean;
  permanentlyDenied: boolean;
}

export interface HePipStateResult {
  supported: boolean;
  isInPictureInPicture: boolean;
  screenSharePipActive: boolean;
}

export interface HeEnterPipResult {
  entered: boolean;
  supported: boolean;
  isInPictureInPicture: boolean;
}

export interface HeAppVersionInfo {
  packageName: string;
  versionCode: number;
  versionName: string;
}

export interface HeNativeBridgePlugin {
  getAppVersionInfo(): Promise<HeAppVersionInfo>;
  getPermissionStates(): Promise<HePermissionStatesResult>;
  requestSinglePermission(options: {
    permission: AndroidRuntimePermissionKey;
  }): Promise<HeSinglePermissionResult>;
  openAppSettings(options?: { target?: 'app' | 'notifications' }): Promise<void>;
  showLocalNotification(options: {
    title: string;
    body: string;
    tag: string;
  }): Promise<{ shown: boolean; reason?: string }>;
  setScreenSharePipState(options: {
    active: boolean;
    aspectWidth?: number;
    aspectHeight?: number;
  }): Promise<{ supported: boolean; screenSharePipActive: boolean }>;
  setBackgroundAudioState(options: {
    active: boolean;
    mode?: 'listen' | 'call';
  }): Promise<{ active: boolean; mode: string }>;
  enterPictureInPicture(options?: {
    aspectWidth?: number;
    aspectHeight?: number;
  }): Promise<HeEnterPipResult>;
  getPipState(): Promise<HePipStateResult>;
  setYouTubeSessionActive(options: {
    active: boolean;
  }): Promise<{ youtubeSessionActive: boolean; screenSharePipActive: boolean }>;
  enterYouTubePictureInPicture(): Promise<HeEnterPipResult>;
  setYouTubeFullscreenLandscape(options: {
    active: boolean;
  }): Promise<{ active: boolean }>;
  openYouTubeBrowser(options?: {
    url?: string;
  }): Promise<{ opened: boolean }>;
  closeYouTubeBrowser(): Promise<{ closed: boolean }>;
  updateYouTubeAuthOverlay(options: {
    state: 'hidden' | 'waiting_auth' | 'expired' | 'rejected' | 'error';
    remainingMs?: number;
    totalMs?: number;
  }): Promise<{ updated: boolean }>;
  openYouTubeCustomTab(options?: { url?: string }): Promise<{ opened: boolean }>;
  openOfficialYouTubeApp(): Promise<{ opened: boolean }>;
  mountYouTubePlayer(options: {
    videoId: string;
    preferredQuality?: string;
    left: number;
    top: number;
    width: number;
    height: number;
    viewportWidth: number;
    viewportHeight: number;
    visible: boolean;
    cornerRadiusDp?: number;
  }): Promise<{
    mounted: boolean;
    origin?: string;
    referer?: string;
    playerPageUrl?: string;
    loadMethod?: string;
  }>;
  updateYouTubePlayerLayout(options: {
    left: number;
    top: number;
    width: number;
    height: number;
    viewportWidth: number;
    viewportHeight: number;
    visible: boolean;
    cornerRadiusDp?: number;
    isMinimized?: boolean;
    isFullscreen?: boolean;
  }): Promise<{ updated: boolean }>;
  sendYouTubePlayerCommand(options: {
    kind: 'play' | 'pause' | 'seek' | 'stop' | 'switch';
    positionSec?: number;
    suppressMs?: number;
    driftThresholdSec?: number;
    videoId?: string;
  }): Promise<{ sent: boolean }>;
  destroyYouTubePlayer(): Promise<{ destroyed: boolean }>;
  getYouTubeEmbedDebugInfo(): Promise<YouTubeEmbedDebugInfo>;
  consumePendingSharedYouTubeVideo(): Promise<{
    hasVideo: boolean;
    videoId?: string;
    videoUrl?: string;
    title?: string;
    shareSeq?: number;
  }>;
  openExternalUrl(options: { url: string }): Promise<{ opened: boolean }>;
  addListener(
    eventName: 'pipModeChanged',
    listenerFunc: (event: { isInPictureInPicture: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'appResumed',
    listenerFunc: (event: HePermissionStatesResult) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'appPaused',
    listenerFunc: (event: { isInPictureInPicture: boolean }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubeVideoSelected',
    listenerFunc: (event: {
      videoId: string;
      videoUrl: string;
      title?: string;
      listId?: string;
      listIndex?: number;
    }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubeSharedVideo',
    listenerFunc: (event: {
      videoId: string;
      videoUrl: string;
      title?: string;
      shareSeq: number;
    }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubeBrowserClosed',
    listenerFunc: (event: { reason: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubeAuthExternal',
    listenerFunc: (event: { url: string; mode?: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubeAuthOverlayAction',
    listenerFunc: (event: { action: 'cancel' | 'retry' | 'back' }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'youtubePlayerEvent',
    listenerFunc: (event: {
      event:
        | 'ready'
        | 'play'
        | 'pause'
        | 'seek'
        | 'progress'
        | 'quality'
        | 'error'
        | 'diag'
        | 'fullscreen_exit'
        | 'back_minimize'
        | 'video_changed'
        | 'expand_from_browser'
        | 'end_session'
        | 'ended';
      positionSec?: number;
      durationSec?: number;
      quality?: string;
      videoId?: string;
      title?: string;
      code?: number;
      message?: string;
    }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativePlugin = registerPlugin<HeNativeBridgePlugin>('HeNativeBridge');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getNativeAppVersionInfo(): Promise<HeAppVersionInfo | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.getAppVersionInfo();
  } catch {
    return null;
  }
}

export async function getNativePermissionStates(): Promise<HePermissionStatesResult | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.getPermissionStates();
  } catch {
    return null;
  }
}

export async function requestNativeSinglePermission(
  permission: AndroidRuntimePermissionKey,
): Promise<HeSinglePermissionResult | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.requestSinglePermission({ permission });
  } catch {
    return null;
  }
}

export async function openNativeAppSettings(
  target: 'app' | 'notifications' = 'app',
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    await NativePlugin.openAppSettings({ target });
    return true;
  } catch {
    return false;
  }
}

export async function showNativeLocalNotification(options: {
  title: string;
  body: string;
  tag: string;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.showLocalNotification(options);
    return res.shown;
  } catch {
    return false;
  }
}

export async function setNativeScreenSharePipState(options: {
  active: boolean;
  aspectWidth?: number;
  aspectHeight?: number;
}): Promise<{ supported: boolean; screenSharePipActive: boolean }> {
  if (!isNativeAndroid()) {
    return { supported: false, screenSharePipActive: false };
  }
  try {
    return await NativePlugin.setScreenSharePipState(options);
  } catch {
    return { supported: false, screenSharePipActive: false };
  }
}

export async function enterNativePictureInPicture(options?: {
  aspectWidth?: number;
  aspectHeight?: number;
}): Promise<HeEnterPipResult> {
  if (!isNativeAndroid()) {
    return { entered: false, supported: false, isInPictureInPicture: false };
  }
  try {
    return await NativePlugin.enterPictureInPicture(options);
  } catch {
    return { entered: false, supported: false, isInPictureInPicture: false };
  }
}

export async function getNativePipState(): Promise<HePipStateResult> {
  if (!isNativeAndroid()) {
    return { supported: false, isInPictureInPicture: false, screenSharePipActive: false };
  }
  try {
    return await NativePlugin.getPipState();
  } catch {
    return { supported: false, isInPictureInPicture: false, screenSharePipActive: false };
  }
}

export async function addNativePipListener(
  listener: (isInPictureInPicture: boolean) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('pipModeChanged', (event) => {
      listener(Boolean(event?.isInPictureInPicture));
    });
  } catch {
    return null;
  }
}

export async function addNativeResumeListener(
  listener: (states: HePermissionStatesResult) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('appResumed', (event) => {
      listener(event);
    });
  } catch {
    return null;
  }
}

export async function addNativePauseListener(
  listener: (isInPictureInPicture: boolean) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('appPaused', (event) => {
      listener(Boolean(event?.isInPictureInPicture));
    });
  } catch {
    return null;
  }
}

export async function setNativeYouTubeSessionActive(active: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativePlugin.setYouTubeSessionActive({ active });
  } catch {
    // ignore
  }
}

export async function enterNativeYouTubePictureInPicture(): Promise<HeEnterPipResult> {
  if (!isNativeAndroid()) {
    return { entered: false, supported: false, isInPictureInPicture: false };
  }
  try {
    return await NativePlugin.enterYouTubePictureInPicture();
  } catch {
    return { entered: false, supported: false, isInPictureInPicture: false };
  }
}

export async function setNativeYouTubeFullscreenLandscape(
  active: boolean,
): Promise<boolean> {
  if (!isNativeAndroid()) {
    try {
      const orientation = screen?.orientation as {
        lock?: (mode: string) => Promise<void>;
        unlock?: () => void;
      } | undefined;
      if (active) {
        if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
        await orientation?.lock?.('landscape');
      } else {
        orientation?.unlock?.();
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      }
      return active;
    } catch {
      return active;
    }
  }
  try {
    const res = await NativePlugin.setYouTubeFullscreenLandscape({ active });
    return Boolean(res.active);
  } catch {
    return false;
  }
}

export async function openNativeYouTubeBrowser(url: string): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.openYouTubeBrowser({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function closeNativeYouTubeBrowser(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativePlugin.closeYouTubeBrowser();
  } catch {
    // ignore
  }
}

export async function openExternalBrowserUrl(url: string): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.openExternalUrl({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function addNativeYouTubeVideoListener(
  listener: (payload: {
    videoId: string;
    videoUrl: string;
    title?: string;
    listId?: string;
    listIndex?: number;
  }) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubeVideoSelected', (event) => {
      if (event?.videoId || event?.listId) listener(event);
    });
  } catch {
    return null;
  }
}

export async function addNativeYouTubeClosedListener(
  listener: (payload: { reason: string }) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubeBrowserClosed', (event) => {
      listener({ reason: event?.reason ?? 'closed' });
    });
  } catch {
    return null;
  }
}

export async function openYouTubeCustomTab(
  url = 'https://www.youtube.com/',
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.openYouTubeCustomTab({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function openOfficialYouTubeApp(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.openOfficialYouTubeApp();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function consumePendingSharedYouTubeVideo(): Promise<{
  videoId: string;
  videoUrl: string;
  title?: string;
  shareSeq: number;
} | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await NativePlugin.consumePendingSharedYouTubeVideo();
    if (!res?.hasVideo || !res.videoId || !res.videoUrl) return null;
    return {
      videoId: res.videoId,
      videoUrl: res.videoUrl,
      title: res.title,
      shareSeq: typeof res.shareSeq === 'number' ? res.shareSeq : 0,
    };
  } catch {
    return null;
  }
}

export async function addNativeYouTubeAuthListener(
  listener: (payload: { url: string; mode?: string }) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubeAuthExternal', (event) => {
      listener({ url: event?.url ?? '', mode: event?.mode });
    });
  } catch {
    return null;
  }
}

export async function addNativeSharedYouTubeVideoListener(
  listener: (payload: {
    videoId: string;
    videoUrl: string;
    title?: string;
    shareSeq: number;
  }) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubeSharedVideo', (event) => {
      if (event?.videoId && event?.videoUrl) {
        listener({
          videoId: event.videoId,
          videoUrl: event.videoUrl,
          title: event.title,
          shareSeq: typeof event.shareSeq === 'number' ? event.shareSeq : 0,
        });
      }
    });
  } catch {
    return null;
  }
}

export interface YouTubeNativePlayerLayoutOptions {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  visible: boolean;
  cornerRadiusDp?: number;
  isMinimized?: boolean;
  isFullscreen?: boolean;
}

export interface YouTubeEmbedDebugInfo {
  appHost: string;
  origin: string;
  referer: string;
  baseUrl?: string;
  historyUrl?: string;
  playerPageUrl: string;
  loadMethod?: string;
  referrerPolicy: string;
  userAgent?: string | null;
  lastVerifiedReferer?: string | null;
  lastVerifiedRefererStatus?: string | null;
  lastVerifiedHost?: string | null;
  lastVerifiedPath?: string | null;
  lastEmbedReferer?: string | null;
  lastEmbedRefererStatus?: string | null;
  lastIframeErrorCode?: number | null;
  pageDiag?: string | null;
  refererEvents?: string[];
  httpErrors?: string[];
  webErrors?: string[];
  consoleMessages?: string[];
  cookiesAccepted?: boolean;
  thirdPartyCookiesAccepted?: boolean;
}

export interface YouTubeNativePlayerEventPayload {
  event:
    | 'ready'
    | 'play'
    | 'pause'
    | 'seek'
    | 'progress'
    | 'quality'
    | 'error'
    | 'diag'
    | 'fullscreen_exit'
    | 'back_minimize'
    | 'video_changed'
    | 'expand_from_browser'
    | 'end_session'
    | 'ended';
  positionSec?: number;
  durationSec?: number;
  quality?: string;
  videoId?: string;
  title?: string;
  code?: number;
  message?: string;
}

export async function mountNativeYouTubePlayer(
  options: YouTubeNativePlayerLayoutOptions & {
    videoId: string;
    preferredQuality?: string;
    listId?: string | null;
    listIndex?: number | null;
  },
): Promise<{
  mounted: boolean;
  origin?: string;
  referer?: string;
  playerPageUrl?: string;
  loadMethod?: string;
}> {
  if (!isNativeAndroid()) return { mounted: false };
  try {
    return await NativePlugin.mountYouTubePlayer(options);
  } catch {
    return { mounted: false };
  }
}

export async function updateNativeYouTubePlayerLayout(
  options: YouTubeNativePlayerLayoutOptions,
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.updateYouTubePlayerLayout(options);
    return Boolean(res?.updated);
  } catch {
    return false;
  }
}

export async function sendNativeYouTubePlayerCommand(options: {
  kind: 'play' | 'pause' | 'seek' | 'stop' | 'switch';
  positionSec?: number;
  suppressMs?: number;
  driftThresholdSec?: number;
  videoId?: string;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.sendYouTubePlayerCommand(options);
    return Boolean(res?.sent);
  } catch {
    return false;
  }
}

export async function destroyNativeYouTubePlayer(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativePlugin.destroyYouTubePlayer();
  } catch {
    // ignore
  }
}

export async function getNativeYouTubeEmbedDebugInfo(): Promise<YouTubeEmbedDebugInfo | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.getYouTubeEmbedDebugInfo();
  } catch {
    return null;
  }
}

export async function addNativeYouTubePlayerEventListener(
  listener: (payload: YouTubeNativePlayerEventPayload) => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubePlayerEvent', (event) => {
      if (event?.event) {
        listener(event);
      }
    });
  } catch {
    return null;
  }
}

export type YouTubeNativeAuthOverlayState =
  | 'hidden'
  | 'waiting_auth'
  | 'expired'
  | 'rejected'
  | 'error';

export async function updateNativeYouTubeAuthOverlay(options: {
  state: YouTubeNativeAuthOverlayState;
  remainingMs?: number;
  totalMs?: number;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.updateYouTubeAuthOverlay(options);
    return Boolean(res?.updated);
  } catch {
    return false;
  }
}

export async function addNativeYouTubeAuthOverlayActionListener(
  listener: (action: 'cancel' | 'retry' | 'back') => void,
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await NativePlugin.addListener('youtubeAuthOverlayAction', (event) => {
      if (event?.action === 'cancel' || event?.action === 'retry' || event?.action === 'back') {
        listener(event.action);
      }
    });
  } catch {
    return null;
  }
}


export async function setNativeBackgroundAudioState(options: {
  active: boolean;
  mode?: 'listen' | 'call';
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await NativePlugin.setBackgroundAudioState(options);
    return Boolean(res?.active);
  } catch {
    return false;
  }
}
