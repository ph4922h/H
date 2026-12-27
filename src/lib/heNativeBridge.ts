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
  enterPictureInPicture(options?: {
    aspectWidth?: number;
    aspectHeight?: number;
  }): Promise<HeEnterPipResult>;
  getPipState(): Promise<HePipStateResult>;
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
