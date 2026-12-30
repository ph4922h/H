/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Camera,
  Check,
  Copy,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Mic,
  Monitor,
  Settings,
  Trash2,
  Unlink,
  Youtube,
} from 'lucide-react';
import { DeviceLockStatusIcon } from './components/DeviceLockStatusIcon';
import { FullscreenScreenViewer } from './components/FullscreenScreenViewer';
import { LocationScreen } from './components/LocationScreen';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import {
  BlockedNotificationsBody,
  MediaModalBody,
  MessageModalBody,
  NotificationsModalBody,
  ScreenModalBody,
  SimpleModal,
  type ActiveModalType,
} from './components/SimpleActionModals';
import { YouTubeBrowserView } from './components/YouTubeBrowserView';
import {
  YouTubeIncomingPrompt,
  YouTubePlayerView,
} from './components/YouTubePlayerView';
import { useHeRtcSession } from './hooks/useHeRtcSession';
import { useLockStateRecovery } from './hooks/useLockStateRecovery';
import { isLockStatusNeedingRecovery } from './lib/lockStateRecovery';
import { useYouTubeSession } from './hooks/useYouTubeSession';
import {
  FOREGROUND_LOCK_CHECK_INTERVAL_MS,
  canRequestRemoteMediaFromE,
  derivePeerPresence,
  evaluateDeviceLockStatus,
  evaluateLocationStatus,
  hasNewerLocationReading,
  type LiveDeviceLockReading,
} from './lib/connectionState';
import {
  auth,
  formatSafeFirebaseError,
  testFirestoreConnection,
} from './lib/firebase';
import {
  addNativePauseListener,
  addNativePipListener,
  addNativeResumeListener,
  addNativeSharedYouTubeVideoListener,
  consumePendingSharedYouTubeVideo,
  enterNativePictureInPicture,
  getNativeAppVersionInfo,
  getNativePipState,
  isNativeAndroid,
  openNativeAppSettings,
  setNativeBackgroundAudioState,
  setNativeScreenSharePipState,
  setNativeYouTubeSessionActive,
} from './lib/heNativeBridge';
import {
  buildSelectedVideoFromUrlOrId,
  type YouTubeSelectedVideo,
} from './lib/youtubeHelpers';
import {
  addBlockedNotificationApp,
  countUnreadNotifications,
  isNotificationAppBlocked,
  loadBlockedNotificationApps,
  loadSeenNotificationState,
  markNotificationsAsSeen,
  partitionNotifications,
  removeBlockedNotificationApp,
  saveBlockedNotificationApps,
  saveSeenNotificationState,
  type SeenNotificationState,
} from './lib/blockedNotifications';
import {
  dismissNotificationPrompt,
  getNotificationPermission,
  getNotificationPermissionAsync,
  isNotificationPromptDismissed,
  requestLocalNotificationPermission,
  showIncomingDeviceNotification,
  type LocalNotificationPermission,
} from './lib/notifications';
import {
  buildPermissionGuidanceCopy,
  ensureSequentialPermissions,
  getStoredNativeVersionCode,
  hasVersionChangedForPermissionRecheck,
  markNativeVersionChecked,
  type PermissionGuidanceInfo,
} from './lib/permissionsManager';
import {
  resolveIncomingMessageSenderLabel,
  shouldAutoRetryScreenOnUnlock,
  type MediaCallDirection,
} from './lib/rtcHelpers';
import {
  createPairingRoom,
  deleteNotificationItem,
  deleteNotificationItems,
  ensureHostRoomForUser,
  signInWithGoogle,
  signOutUser,
  subscribeNotifications,
  subscribeRoom,
  fetchTelemetryFromServer,
  subscribeTelemetry,
  unpairRoom,
  type DeviceNotificationDoc,
  type DeviceRole,
  type PairingRoomDoc,
  type TelemetryDoc,
} from './services/roomService';
import {
  clearMessageChunksBestEffort,
  sendScreenMessage,
  subscribeSignal,
  writeSignal,
  type SignalDoc,
} from './services/webrtcService';

export default function App() {
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [isLocalOnline, setIsLocalOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isAppForeground, setIsAppForeground] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );

  // Picture-in-Picture nativo oficial (somente durante transmissão de tela ou câmera, NUNCA no YouTube)
  const [pipSupported, setPipSupported] = useState(false);
  const [isInPip, setIsInPip] = useState(false);
  const [youtubeActive, setYoutubeActive] = useState(false);

  // Orientação contextual para permissões Android
  const [permissionGuidance, setPermissionGuidance] =
    useState<PermissionGuidanceInfo | null>(null);

  useEffect(() => {
    const onOnline = () => setIsLocalOnline(true);
    const onOffline = () => setIsLocalOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Verificação a cada 1 segundo do estado de bloqueio / "?" apenas em primeiro plano
  useEffect(() => {
    if (!isAppForeground) return;
    setNowMs(Date.now());
    const timer = window.setInterval(
      () => setNowMs(Date.now()),
      FOREGROUND_LOCK_CHECK_INTERVAL_MS,
    );
    return () => window.clearInterval(timer);
  }, [isAppForeground]);

  const notificationsOpen = activeModal === 'notifications';
  const locationOpen = activeModal === 'location';
  const [showBlockedNotifications, setShowBlockedNotifications] = useState(false);
  const [clearingNotifications, setClearingNotifications] = useState(false);
  const notificationsOpenRef = useRef(notificationsOpen);
  notificationsOpenRef.current = notificationsOpen;
  const prevNotificationsOpenRef = useRef(notificationsOpen);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (showBlockedNotifications) {
          setShowBlockedNotifications(false);
        } else {
          setActiveModal(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notificationsOpen, showBlockedNotifications]);

  // Firebase Auth e sala privada (H e E)
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<DeviceRole | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<PairingRoomDoc | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryDoc | null>(null);

  const [authBusy, setAuthBusy] = useState(false);
  const [unpairBusy, setUnpairBusy] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Sinais do Firestore
  const [callSignal, setCallSignal] = useState<SignalDoc | null>(null);
  const [screenSignal, setScreenSignal] = useState<SignalDoc | null>(null);
  const [messageSignal, setMessageSignal] = useState<SignalDoc | null>(null);
  const [lastSentMessage, setLastSentMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<DeviceNotificationDoc[]>([]);
  const [refreshingLocation, setRefreshingLocation] = useState(false);
  const [locationRefreshFeedback, setLocationRefreshFeedback] = useState<string | null>(null);
  const locationFeedbackTimerRef = useRef<number | null>(null);
  const screenVideoAspectRef = useRef<{ width: number; height: number }>({ width: 9, height: 16 });
  const cameraVideoAspectRef = useRef<{ width: number; height: number }>({ width: 9, height: 16 });
  const prevIsInPipRef = useRef(false);
  const isInPipRef = useRef(false);
  isInPipRef.current = isInPip;
  const screenLifecycleCallbacksRef = useRef<{
    onAppLeft: () => void;
    onAppReturned: () => void;
  }>({
    onAppLeft: () => {},
    onAppReturned: () => {},
  });
  const [liveLockState, setLiveLockState] = useState<LiveDeviceLockReading | null>(null);
  const telemetryRef = useRef<TelemetryDoc | null>(null);
  telemetryRef.current = telemetry;
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const seenNotificationIdsRef = useRef<Set<string> | null>(null);
  const [blockedNotifApps, setBlockedNotifApps] = useState<string[]>([]);
  const blockedNotifAppsRef = useRef<string[]>([]);
  blockedNotifAppsRef.current = blockedNotifApps;
  const [seenNotifState, setSeenNotifState] = useState<SeenNotificationState | null>(null);
  const seenNotifStateRef = useRef<SeenNotificationState | null>(null);
  seenNotifStateRef.current = seenNotifState;
  const bgAudioRef = useRef<HTMLAudioElement | null>(null);
  const [bgAudioBlocked, setBgAudioBlocked] = useState(false);

  const [notifPermission, setNotifPermission] =
    useState<LocalNotificationPermission>(() => getNotificationPermission());
  const [showNotifPrompt, setShowNotifPrompt] = useState<boolean>(
    () =>
      !isNativeAndroid() &&
      getNotificationPermission() === 'default' &&
      !isNotificationPromptDismissed(),
  );

  // Sincronização de permissões nativas na abertura, atualização de versão e retorno ao app (onResume)
  useEffect(() => {
    let active = true;

    const syncNativeState = async () => {
      const [perm, pipState, versionInfo] = await Promise.all([
        getNotificationPermissionAsync(),
        getNativePipState(),
        getNativeAppVersionInfo(),
      ]);
      if (!active) return;

      setNotifPermission(perm);
      setPipSupported(pipState.supported);
      setIsInPip(pipState.isInPictureInPicture);

      if (isNativeAndroid()) {
        const versionChanged = hasVersionChangedForPermissionRecheck(
          versionInfo?.versionCode ?? null,
          getStoredNativeVersionCode(),
        );
        if (versionInfo?.versionCode) {
          markNativeVersionChecked(versionInfo.versionCode);
        }
        if (perm === 'default' && (versionChanged || !isNotificationPromptDismissed())) {
          setShowNotifPrompt(true);
        } else if (perm !== 'default') {
          setShowNotifPrompt(false);
        }
      }
    };

    void syncNativeState();

    let pipHandle: { remove: () => Promise<void> } | null = null;
    let resumeHandle: { remove: () => Promise<void> } | null = null;
    let pauseHandle: { remove: () => Promise<void> } | null = null;

    const handleVisibilityChange = () => {
      if (!active) return;
      const visible = document.visibilityState !== 'hidden';
      setIsAppForeground(visible);
      if (!visible) {
        if (!isInPipRef.current) {
          if (isNativeAndroid()) {
            void getNativePipState().then((pipState) => {
              if (active && !pipState.isInPictureInPicture) {
                screenLifecycleCallbacksRef.current.onAppLeft();
              }
            });
          } else {
            screenLifecycleCallbacksRef.current.onAppLeft();
          }
        }
      } else {
        setNowMs(Date.now());
        screenLifecycleCallbacksRef.current.onAppReturned();
      }
    };

    const handlePageHide = () => {
      if (!active) return;
      setIsAppForeground(false);
      if (!isInPipRef.current && !isNativeAndroid()) {
        screenLifecycleCallbacksRef.current.onAppLeft();
      }
    };

    const handlePageShow = () => {
      if (!active) return;
      setIsAppForeground(true);
      setNowMs(Date.now());
      screenLifecycleCallbacksRef.current.onAppReturned();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);

    const handleDomPipEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ isInPictureInPicture?: boolean }>).detail;
      if (active && typeof detail?.isInPictureInPicture === 'boolean') {
        setIsInPip(detail.isInPictureInPicture);
      }
    };
    window.addEventListener('he:pip', handleDomPipEvent);

    void addNativePipListener((inPip) => {
      if (active) setIsInPip(inPip);
    }).then((handle) => {
      pipHandle = handle;
    });

    void addNativePauseListener((pausedInPip) => {
      if (!active) return;
      setIsAppForeground(pausedInPip);
      if (!pausedInPip) {
        screenLifecycleCallbacksRef.current.onAppLeft();
      }
    }).then((handle) => {
      pauseHandle = handle;
    });

    void addNativeResumeListener((states) => {
      if (!active) return;
      setIsAppForeground(true);
      setNowMs(Date.now());
      screenLifecycleCallbacksRef.current.onAppReturned();
      const mapped: LocalNotificationPermission =
        states.notifications === 'granted'
          ? 'granted'
          : states.notifications === 'denied'
            ? 'denied'
            : states.notifications === 'prompt' ||
                states.notifications === 'prompt-with-rationale'
              ? 'default'
              : 'unsupported';
      setNotifPermission(mapped);
      if (mapped === 'granted') {
        setShowNotifPrompt(false);
        setPermissionGuidance((prev) =>
          prev?.permission === 'notifications' ? null : prev,
        );
      }
      void getNativePipState().then((pipState) => {
        if (active) setIsInPip(pipState.isInPictureInPicture);
      });
    }).then((handle) => {
      resumeHandle = handle;
    });

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('he:pip', handleDomPipEvent);
      void pipHandle?.remove();
      void resumeHandle?.remove();
      void pauseHandle?.remove();
    };
  }, []);

  const handleRequestNotifPermission = async () => {
    const result = await requestLocalNotificationPermission();
    setNotifPermission(result);
    if (result !== 'default') {
      setShowNotifPrompt(false);
    }
    if (result === 'denied' && isNativeAndroid()) {
      setPermissionGuidance(buildPermissionGuidanceCopy('notifications', true));
    }
  };

  const handleDismissNotifPrompt = () => {
    dismissNotificationPrompt();
    setShowNotifPrompt(false);
  };

  const recoveredRoomCodesRef = useRef<Set<string>>(new Set());

  // Inicialização Firebase Auth
  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        recoveredRoomCodesRef.current.clear();
        setRole(null);
        setRoomCode(null);
        setRoom(null);
        setTelemetry(null);
        setCallSignal(null);
        setScreenSignal(null);
        setMessageSignal(null);
        setNotifications([]);
        setNotificationsLoading(false);
        setNotificationsError(null);
        setLastSentMessage(null);
        setConfirmUnpair(false);
        setConfirmSignOut(false);
        setAuthReady(true);
        return;
      }
      try {
        const { roomCode: verifiedRoomCode } = await ensureHostRoomForUser(
          nextUser,
          'Celular H',
        );
        setRole('H');
        setRoomCode(verifiedRoomCode);
        setPairingError(null);
      } catch (err) {
        console.error(err);
        setPairingError(
          formatSafeFirebaseError(
            err,
            'Não foi possível preparar o código de pareamento agora.',
          ),
        );
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Inscrição na sala privada (com recuperação segura caso a sala tenha sido excluída ou pertença a outro host)
  useEffect(() => {
    if (!authReady || !user || !roomCode) {
      setRoom(null);
      return;
    }
    return subscribeRoom(
      roomCode,
      (nextRoom) => {
        if (!nextRoom || nextRoom.hostUid !== user.uid) {
          setRoom(null);
          if (!recoveredRoomCodesRef.current.has(roomCode)) {
            recoveredRoomCodesRef.current.add(roomCode);
            void createPairingRoom(user, 'Celular H')
              .then((newCode) => {
                setRole('H');
                setRoomCode(newCode);
                setPairingError(null);
              })
              .catch((err) => {
                setPairingError(
                  formatSafeFirebaseError(
                    err,
                    'Não foi possível recuperar a sala de pareamento.',
                  ),
                );
              });
          }
          return;
        }
        setRoom(nextRoom);
        setRole('H');
        if (nextRoom.status !== 'paired' || !nextRoom.guestUid) {
          setConfirmUnpair(false);
        }
      },
      (err) => {
        setPairingError(
          formatSafeFirebaseError(
            err,
            'Não foi possível acompanhar a sala de pareamento.',
          ),
        );
      },
    );
  }, [authReady, user, roomCode]);

  const isPaired = room?.status === 'paired' && Boolean(room.guestUid);

  const peerUid = useMemo(() => {
    if (!room || !user) return null;
    return room.hostUid === user.uid ? room.guestUid : room.hostUid;
  }, [room, user]);

  useEffect(() => {
    if (!user || !isPaired) {
      setLiveLockState(null);
    }
  }, [isPaired, user]);

  const lockStatus = useMemo(
    () =>
      evaluateDeviceLockStatus({
        isPaired,
        telemetry,
        liveLockState,
        nowMs,
      }),
    [isPaired, liveLockState, nowMs, telemetry],
  );
  const canRequestRemoteMedia = canRequestRemoteMediaFromE(lockStatus);

  // Reavalia imediatamente no limite exato da janela de 2 min quando em primeiro plano
  useEffect(() => {
    if (!isAppForeground) return;
    const expiresAtMs = lockStatus.expiresAtMs;
    if (typeof expiresAtMs !== 'number' || !Number.isFinite(expiresAtMs)) return;
    const delayMs = Math.max(50, expiresAtMs - Date.now() + 25);
    const timer = window.setTimeout(() => setNowMs(Date.now()), delayMs);
    return () => window.clearTimeout(timer);
  }, [isAppForeground, lockStatus.expiresAtMs]);

  const handleLiveLockState = useCallback((reading: LiveDeviceLockReading | null) => {
    setLiveLockState(reading);
    setNowMs(Date.now());
  }, []);

  const rtcScreenViewOpenRef = useRef(false);
  const screenShareMicActiveRef = useRef(false);
  const screenShareCameraActiveRef = useRef(false);

  const rtc = useHeRtcSession({
    roomCode,
    userUid: user?.uid ?? null,
    peerUid,
    callSignal,
    screenSignal,
    canRequestRemoteMedia: true,
    remoteMediaBlockedReason: null,
    onLiveLockState: handleLiveLockState,
    onCameraReady: useCallback(() => {
      setActiveModal((prev) => (prev === 'camera' ? null : prev));
    }, []),
    onScreenReady: useCallback(() => {
      setActiveModal((prev) => (prev === 'screen' ? null : prev));
    }, []),
    onCallAcceptedModal: useCallback((type: 'audio_call' | 'video_call') => {
      if (
        rtcScreenViewOpenRef.current ||
        screenShareMicActiveRef.current ||
        screenShareCameraActiveRef.current
      ) {
        return;
      }
      setActiveModal(type === 'video_call' ? 'camera' : 'mic');
    }, []),
    onCallEndedModal: useCallback(() => {
      setActiveModal((prev) => (prev === 'camera' ? null : prev));
    }, []),
    onScreenEndedModal: useCallback(() => {
      setActiveModal((prev) => (prev === 'screen' ? null : prev));
    }, []),
  });

  const handleYouTubePipLock = useCallback((active: boolean) => {
    setYoutubeActive(active);
    void setNativeYouTubeSessionActive(active);
    if (active) {
      void setNativeScreenSharePipState({ active: false });
    }
  }, []);

  const lockRecovery = useLockStateRecovery({
    roomCode,
    isPaired,
    isLocalOnline,
    isAppForeground,
    lockKind: lockStatus.kind,
    lockAgeMs: lockStatus.ageMs,
    liveLockState,
    onTelemetryFetched: setTelemetry,
    onProbeDataChannel: rtc.requestLockStateProbe,
  });

  const yt = useYouTubeSession({
    roomCode,
    userUid: user?.uid ?? null,
    peerUid,
    isPaired,
    isLocalOnline,
    onForceDisableNativePip: handleYouTubePipLock,
  });

  const [queuedSharedVideo, setQueuedSharedVideo] =
    useState<YouTubeSelectedVideo | null>(null);
  const lastHandledShareSeqRef = useRef<number>(0);
  const ytShareHandlerRef = useRef(yt.requestVideoAuthorization);
  const ytCloseBrowserRef = useRef(yt.closeBrowser);
  ytShareHandlerRef.current = yt.requestVideoAuthorization;
  ytCloseBrowserRef.current = yt.closeBrowser;

  const processSharedYouTubePayload = useCallback(
    (payload: {
      videoId: string;
      videoUrl: string;
      title?: string;
      shareSeq?: number;
    }) => {
      const seq = typeof payload.shareSeq === 'number' ? payload.shareSeq : 0;
      if (seq > 0 && seq <= lastHandledShareSeqRef.current) {
        return;
      }
      const selected = buildSelectedVideoFromUrlOrId(
        payload.videoUrl || payload.videoId,
        payload.title ?? null,
      );
      if (!selected) return;
      if (seq > 0) {
        lastHandledShareSeqRef.current = seq;
      }
      ytCloseBrowserRef.current();
      setActiveModal(null);
      setQueuedSharedVideo(selected);
    },
    [],
  );

  // Dispara o vídeo compartilhado assim que autenticação e estado da sala estiverem carregados
  useEffect(() => {
    if (!queuedSharedVideo || !authReady) return;
    const roomSettled = !user || !roomCode || room !== null;
    if (!roomSettled) return;
    const nextVideo = queuedSharedVideo;
    setQueuedSharedVideo(null);
    void ytShareHandlerRef.current(nextVideo);
  }, [authReady, queuedSharedVideo, room, roomCode, user]);

  // Recebe vídeos compartilhados do app oficial do YouTube (Compartilhar -> H & E)
  useEffect(() => {
    if (!isNativeAndroid() || !authReady) return;
    let active = true;
    let sharedHandle: { remove: () => Promise<void> } | null = null;
    let resumeShareHandle: { remove: () => Promise<void> } | null = null;

    const checkPending = () => {
      void consumePendingSharedYouTubeVideo().then((pending) => {
        if (active && pending) {
          processSharedYouTubePayload(pending);
        }
      });
    };

    checkPending();

    void addNativeSharedYouTubeVideoListener((payload) => {
      if (active) {
        processSharedYouTubePayload(payload);
      }
    }).then((h) => {
      sharedHandle = h;
    });

    void addNativeResumeListener(() => {
      if (active) checkPending();
    }).then((h) => {
      resumeShareHandle = h;
    });

    return () => {
      active = false;
      void sharedHandle?.remove();
      void resumeShareHandle?.remove();
    };
  }, [authReady, processSharedYouTubePayload]);

  screenLifecycleCallbacksRef.current.onAppLeft = rtc.handleAppLeftDuringScreenShare;
  screenLifecycleCallbacksRef.current.onAppReturned =
    rtc.handleAppReturnedDuringScreenShare;

  const {
    screenViewOpen: rtcScreenViewOpen,
    screenRecoveryState: rtcScreenRecoveryState,
    retryScreenConnection,
  } = rtc;
  rtcScreenViewOpenRef.current = rtcScreenViewOpen;
  screenShareMicActiveRef.current = rtc.screenShareMicActive;
  screenShareCameraActiveRef.current = rtc.screenShareCameraActive;
  const wasLockedDuringScreenShareRef = useRef(false);

  useEffect(() => {
    if (!rtcScreenViewOpen) {
      wasLockedDuringScreenShareRef.current = false;
      return;
    }

    if (lockStatus.kind === 'locked') {
      // Mantém a sessão e o PeerConnection da transmissão vivos quando o aparelho E bloqueia a tela.
      wasLockedDuringScreenShareRef.current = true;
      return;
    }

    if (rtcScreenRecoveryState === 'idle') {
      wasLockedDuringScreenShareRef.current = false;
      return;
    }

    if (
      shouldAutoRetryScreenOnUnlock({
        screenViewOpen: rtcScreenViewOpen,
        recoveryState: rtcScreenRecoveryState,
        lockKind: lockStatus.kind,
        wasLockedDuringSession: wasLockedDuringScreenShareRef.current,
      })
    ) {
      wasLockedDuringScreenShareRef.current = false;
      void retryScreenConnection();
    }
  }, [
    lockStatus.kind,
    retryScreenConnection,
    rtcScreenRecoveryState,
    rtcScreenViewOpen,
  ]);

  const isCameraViewOpen = Boolean(
    !rtc.screenShareCameraActive &&
      (rtc.cameraViewOpen ||
        (rtc.remoteCallStream &&
          rtc.cameraStreamReady &&
          callSignal?.type === 'video_call')),
  );

  // Mantém classe CSS global sincronizada e restaura escala/scroll ao sair do PiP
  useEffect(() => {
    const wasInPip = prevIsInPipRef.current;
    prevIsInPipRef.current = isInPip;
    document.documentElement.classList.toggle('he-in-pip', isInPip);
    if (wasInPip && !isInPip) {
      document.documentElement.classList.remove('he-in-pip');
      document.documentElement.style.zoom = '';
      document.body.style.zoom = '';
      window.scrollTo(0, 0);
    }
    return () => {
      document.documentElement.classList.remove('he-in-pip');
    };
  }, [isInPip]);

  // Garante retorno à escala e ao scroll padrão ao encerrar os visualizadores
  useEffect(() => {
    if (!rtc.screenViewOpen && !isCameraViewOpen && !isInPip) {
      document.documentElement.classList.remove('he-in-pip');
      document.documentElement.style.zoom = '';
      document.body.style.zoom = '';
      window.scrollTo(0, 0);
    }
  }, [isCameraViewOpen, isInPip, rtc.screenViewOpen]);

  // Limpa timer de feedback da atualização GPS ao desmontar
  useEffect(() => {
    return () => {
      if (locationFeedbackTimerRef.current !== null) {
        window.clearTimeout(locationFeedbackTimerRef.current);
      }
    };
  }, []);

  // Mantém o estado nativo de auto-PiP sincronizado com transmissão de tela OU câmera ativa
  // (estritamente bloqueado enquanto o YouTube estiver aberto ou em sessão)
  useEffect(() => {
    if (youtubeActive) {
      void setNativeScreenSharePipState({ active: false });
      return;
    }
    const screenPipEligible =
      rtc.screenViewOpen && rtc.screenRecoveryState !== 'timed_out';
    const cameraPipEligible =
      isCameraViewOpen && rtc.cameraRecoveryState !== 'timed_out';
    const pipEligible = screenPipEligible || cameraPipEligible;
    const { width, height } = screenPipEligible
      ? screenVideoAspectRef.current
      : cameraVideoAspectRef.current;
    void setNativeScreenSharePipState({
      active: pipEligible,
      aspectWidth: width,
      aspectHeight: height,
    });
  }, [
    isCameraViewOpen,
    rtc.cameraRecoveryState,
    rtc.screenRecoveryState,
    rtc.screenViewOpen,
    youtubeActive,
  ]);

  const handleVideoDimensionsChange = useCallback(
    (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      screenVideoAspectRef.current = { width, height };
      if (!youtubeActive && rtc.screenViewOpen && rtc.screenRecoveryState !== 'timed_out') {
        void setNativeScreenSharePipState({
          active: true,
          aspectWidth: width,
          aspectHeight: height,
        });
      }
    },
    [rtc.screenRecoveryState, rtc.screenViewOpen, youtubeActive],
  );

  const handleCameraVideoDimensionsChange = useCallback(
    (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      cameraVideoAspectRef.current = { width, height };
      if (!youtubeActive && isCameraViewOpen && rtc.cameraRecoveryState !== 'timed_out') {
        void setNativeScreenSharePipState({
          active: true,
          aspectWidth: width,
          aspectHeight: height,
        });
      }
    },
    [isCameraViewOpen, rtc.cameraRecoveryState, youtubeActive],
  );

  const showLocationFeedback = useCallback((message: string) => {
    setLocationRefreshFeedback(message);
    if (locationFeedbackTimerRef.current !== null) {
      window.clearTimeout(locationFeedbackTimerRef.current);
    }
    locationFeedbackTimerRef.current = window.setTimeout(() => {
      setLocationRefreshFeedback(null);
      locationFeedbackTimerRef.current = null;
    }, 3500);
  }, []);

  // Consulta diretamente o servidor (sem cache) em busca de nova leitura GPS publicada por E
  const handleRefreshLocation = useCallback(async () => {
    if (!roomCode || !isPaired || refreshingLocation) return;
    setRefreshingLocation(true);
    setLocationRefreshFeedback(null);
    const previous = telemetryRef.current;
    try {
      const latest = await fetchTelemetryFromServer(roomCode);
      if (latest && typeof latest.lat === 'number' && typeof latest.lng === 'number') {
        setTelemetry(latest);
        if (hasNewerLocationReading(previous, latest)) {
          showLocationFeedback('Localização atualizada.');
        } else {
          showLocationFeedback('Localização mais recente confirmada.');
        }
      } else if (latest) {
        setTelemetry(latest);
        showLocationFeedback(
          latest.locationSharing === false
            ? 'Compartilhamento de localização desativado no outro aparelho.'
            : 'Aguardando coordenadas GPS do outro aparelho.',
        );
      } else {
        showLocationFeedback('Nenhuma localização disponível no momento.');
      }
    } catch {
      showLocationFeedback('Não foi possível atualizar a localização agora.');
    } finally {
      setRefreshingLocation(false);
    }
  }, [isPaired, refreshingLocation, roomCode, showLocationFeedback]);

  // Inscrição em telemetria, sinais e notificações quando pareado
  useEffect(() => {
    if (!roomCode) {
      setBlockedNotifApps([]);
      blockedNotifAppsRef.current = [];
      setSeenNotifState(null);
      seenNotifStateRef.current = null;
      return;
    }
    const loadedBlocked = loadBlockedNotificationApps(roomCode);
    setBlockedNotifApps(loadedBlocked);
    blockedNotifAppsRef.current = loadedBlocked;
    const loadedSeen = loadSeenNotificationState(roomCode);
    setSeenNotifState(loadedSeen);
    seenNotifStateRef.current = loadedSeen;
  }, [roomCode]);

  useEffect(() => {
    if (!authReady || !user || !roomCode || !isPaired) {
      rtc.cleanupAllMedia();
      setTelemetry(null);
      setCallSignal(null);
      setScreenSignal(null);
      setMessageSignal(null);
      setNotifications([]);
      setNotificationsLoading(false);
      setNotificationsError(null);
      setShowBlockedNotifications(false);
      seenNotificationIdsRef.current = null;
      return;
    }
    setNotificationsLoading(true);
    setNotificationsError(null);

    const u1 = subscribeTelemetry(roomCode, setTelemetry, (err) => {
      setPairingError(
        formatSafeFirebaseError(
          err,
          'Erro ao sincronizar telemetria do aparelho conectado.',
        ),
      );
    });
    const u2 = subscribeSignal(roomCode, 'call', setCallSignal, (err) => {
      setPairingError(
        formatSafeFirebaseError(err, 'Erro na sinalização de chamada.'),
      );
    });
    const u3 = subscribeSignal(roomCode, 'screen', setScreenSignal, (err) => {
      setPairingError(
        formatSafeFirebaseError(err, 'Erro na sinalização de tela.'),
      );
    });
    const u4 = subscribeSignal(
      roomCode,
      'message',
      setMessageSignal,
      (err) => {
        setPairingError(
          formatSafeFirebaseError(err, 'Erro ao sincronizar mensagens.'),
        );
      },
    );
    const u5 = subscribeNotifications(
      roomCode,
      (items) => {
        setNotifications(items);
        setNotificationsLoading(false);
        setNotificationsError(null);
        const { visible: nonBlockedItems } = partitionNotifications(
          items,
          blockedNotifAppsRef.current,
        );
        if (seenNotifStateRef.current === null) {
          const initialSeen = markNotificationsAsSeen(nonBlockedItems, null);
          seenNotifStateRef.current = initialSeen;
          setSeenNotifState(initialSeen);
          saveSeenNotificationState(roomCode, initialSeen);
        } else if (notificationsOpenRef.current) {
          const updatedSeen = markNotificationsAsSeen(
            nonBlockedItems,
            seenNotifStateRef.current,
          );
          seenNotifStateRef.current = updatedSeen;
          setSeenNotifState(updatedSeen);
          saveSeenNotificationState(roomCode, updatedSeen);
        }
        if (seenNotificationIdsRef.current === null) {
          seenNotificationIdsRef.current = new Set(items.map((item) => item.id));
          return;
        }
        const seen = seenNotificationIdsRef.current;
        const freshItems = items.filter((item) => !seen.has(item.id));
        freshItems.forEach((item) => seen.add(item.id));
        freshItems
          .slice()
          .reverse()
          .forEach((item) => {
            if (isNotificationAppBlocked(item.appName, blockedNotifAppsRef.current)) {
              return;
            }
            void showIncomingDeviceNotification(item);
          });
      },
      (err) => {
        const msg = formatSafeFirebaseError(
          err,
          'Erro ao acompanhar notificações.',
        );
        setNotificationsLoading(false);
        setNotificationsError(msg);
        setPairingError(msg);
      },
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user, roomCode, isPaired]);

  const { visible: visibleNotifications, silenced: silencedNotifications } = useMemo(
    () => partitionNotifications(notifications, blockedNotifApps),
    [notifications, blockedNotifApps],
  );

  const unreadNotifCount = useMemo(
    () => countUnreadNotifications(visibleNotifications, seenNotifState),
    [visibleNotifications, seenNotifState],
  );

  useEffect(() => {
    const wasOpen = prevNotificationsOpenRef.current;
    prevNotificationsOpenRef.current = notificationsOpen;
    if (!notificationsOpen && wasOpen) {
      setShowBlockedNotifications(false);
    }
    if (!roomCode) return;
    if (notificationsOpen || wasOpen) {
      const nextSeen = markNotificationsAsSeen(
        visibleNotifications,
        seenNotifStateRef.current,
      );
      const prevIds = seenNotifStateRef.current?.seenIds ?? [];
      const changed =
        seenNotifStateRef.current === null ||
        nextSeen.lastSeenMs !== seenNotifStateRef.current.lastSeenMs ||
        nextSeen.seenIds.length !== prevIds.length ||
        nextSeen.seenIds.some((id, idx) => id !== prevIds[idx]);
      if (changed) {
        seenNotifStateRef.current = nextSeen;
        setSeenNotifState(nextSeen);
        saveSeenNotificationState(roomCode, nextSeen);
      }
    }
  }, [notificationsOpen, roomCode, visibleNotifications]);

  const handleBlockNotificationApp = useCallback(
    (appName: string) => {
      const next = addBlockedNotificationApp(blockedNotifAppsRef.current, appName);
      blockedNotifAppsRef.current = next;
      setBlockedNotifApps(next);
      saveBlockedNotificationApps(roomCode, next);
    },
    [roomCode],
  );

  const handleUnblockNotificationApp = useCallback(
    (appName: string) => {
      const next = removeBlockedNotificationApp(blockedNotifAppsRef.current, appName);
      blockedNotifAppsRef.current = next;
      setBlockedNotifApps(next);
      saveBlockedNotificationApps(roomCode, next);
    },
    [roomCode],
  );

  const handleClearNotifications = useCallback(
    async (itemsToDelete: DeviceNotificationDoc[]) => {
      if (!roomCode || itemsToDelete.length === 0 || clearingNotifications) return;
      setClearingNotifications(true);
      try {
        await deleteNotificationItems(
          roomCode,
          itemsToDelete.map((item) => item.id),
        );
      } finally {
        setClearingNotifications(false);
      }
    },
    [clearingNotifications, roomCode],
  );

  const isAudioCallSessionActive = Boolean(
    callSignal?.type === 'audio_call' &&
      (callSignal.status === 'accepted' ||
        (callSignal.status === 'ringing' && callSignal.fromUid === user?.uid)) &&
      !isCameraViewOpen &&
      !rtc.screenShareCameraActive,
  );
  const bgAudioMode: 'listen' | 'call' = rtc.localCallStream?.getAudioTracks().length
    ? 'call'
    : 'listen';

  useEffect(() => {
    void setNativeBackgroundAudioState({
      active: isAudioCallSessionActive,
      mode: bgAudioMode,
    });
  }, [isAudioCallSessionActive, bgAudioMode]);

  useEffect(() => {
    const el = bgAudioRef.current;
    if (!el) return;
    const shouldAttach =
      callSignal?.type === 'audio_call' &&
      !isCameraViewOpen &&
      !rtc.screenShareCameraActive &&
      Boolean(rtc.remoteCallStream);
    const targetStream = shouldAttach ? rtc.remoteCallStream : null;
    if (el.srcObject !== targetStream) {
      el.srcObject = targetStream;
    }
    if (targetStream && targetStream.getAudioTracks().length > 0) {
      void el.play().then(
        () => setBgAudioBlocked(false),
        () => setBgAudioBlocked(true),
      );
    } else {
      setBgAudioBlocked(false);
    }
  }, [
    callSignal?.type,
    isCameraViewOpen,
    rtc.remoteCallStream,
    rtc.screenShareCameraActive,
  ]);

  const handleUnlockBgAudio = useCallback(() => {
    const el = bgAudioRef.current;
    if (!el) return;
    void el.play().then(
      () => setBgAudioBlocked(false),
      () => setBgAudioBlocked(true),
    );
  }, []);

  const presence = useMemo(
    () =>
      derivePeerPresence({
        isLocalOnline,
        room,
        telemetry,
        nowMs,
      }),
    [isLocalOnline, nowMs, room, telemetry],
  );

  const locationStatus = useMemo(
    () =>
      evaluateLocationStatus({
        isPaired,
        telemetry,
        nowMs,
      }),
    [isPaired, nowMs, telemetry],
  );

  const handleToggleScreenShareMicWithPermissions = useCallback(async () => {
    if (rtc.screenShareMicActive) {
      await rtc.handleToggleScreenShareMic();
      return;
    }
    const check = await ensureSequentialPermissions('mic_sendrecv');
    if (!check.granted) {
      if (check.guidance) {
        setPermissionGuidance(check.guidance);
      }
      return;
    }
    await rtc.handleToggleScreenShareMic();
  }, [rtc]);

  // Verificação sequencial de permissões apenas quando H transmite câmera ou microfone local
  const handleStartCallWithPermissions = useCallback(
    async (
      type: 'audio_call' | 'video_call',
      direction: MediaCallDirection = 'recvonly',
    ) => {
      if (direction === 'sendrecv') {
        const check = await ensureSequentialPermissions(
          type === 'video_call' ? 'camera_sendrecv' : 'mic_sendrecv',
        );
        if (!check.granted) {
          if (check.guidance) {
            setPermissionGuidance(check.guidance);
          }
          return;
        }
      }
      await rtc.handleStartCall(type, direction);
    },
    [canRequestRemoteMedia, rtc],
  );

  // Login / Logout / Pareamento
  const handleSignIn = async () => {
    setAuthBusy(true);
    setPairingError(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      setPairingError(
        formatSafeFirebaseError(
          error,
          'Não foi possível entrar com a conta Google.',
        ),
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (signOutBusy) return;
    setSignOutBusy(true);
    setPairingError(null);
    rtc.cleanupAllMedia();
    try {
      await signOutUser();
      setConfirmSignOut(false);
    } catch (error) {
      setPairingError(
        formatSafeFirebaseError(error, 'Não foi possível sair da conta agora.'),
      );
    } finally {
      setSignOutBusy(false);
    }
  };

  const handleUnpair = async () => {
    if (!roomCode || !user || unpairBusy) return;
    setUnpairBusy(true);
    setPairingError(null);
    rtc.cleanupAllMedia();
    try {
      await unpairRoom(roomCode, user.uid);
      setTelemetry(null);
      setCallSignal(null);
      setScreenSignal(null);
      setMessageSignal(null);
      setNotifications([]);
      setNotificationsLoading(false);
      setNotificationsError(null);
      seenNotificationIdsRef.current = null;
      setLastSentMessage(null);
      setConfirmUnpair(false);
    } catch (error) {
      setPairingError(
        formatSafeFirebaseError(
          error,
          'Não foi possível desvincular a sala agora.',
        ),
      );
    } finally {
      setUnpairBusy(false);
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomCode);
      } else {
        const helper = document.createElement('textarea');
        helper.value = roomCode;
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.focus();
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  // Mensagem direta na tela
  const handleSendMessage = async (text: string) => {
    if (!roomCode || !user || !peerUid) {
      throw new Error('Pareie o outro aparelho antes de enviar mensagens.');
    }
    const cleaned = text.trim();
    if (!cleaned) {
      throw new Error('Digite uma mensagem antes de enviar.');
    }
    try {
      await sendScreenMessage(roomCode, user.uid, peerUid, cleaned);
      setLastSentMessage(cleaned.length > 500 ? `${cleaned.slice(0, 500)}…` : cleaned);
    } catch (err) {
      throw new Error(
        formatSafeFirebaseError(err, 'Falha ao gravar mensagem no Firestore.'),
      );
    }
  };

  const handleCancelPendingMessage = async () => {
    if (!roomCode || !messageSignal) return;
    const prevMessageId = messageSignal.messageId ?? null;
    try {
      await writeSignal(roomCode, 'message', {
        ...messageSignal,
        status: 'ended',
        messageText: messageSignal.messageText ?? null,
      });
      if (prevMessageId) {
        void clearMessageChunksBestEffort(roomCode, prevMessageId);
      }
    } catch (err) {
      throw new Error(
        formatSafeFirebaseError(err, 'Falha ao cancelar mensagem.'),
      );
    }
  };

  const handleDismissMessage = async () => {
    if (!roomCode || !messageSignal) return;
    const prevMessageId = messageSignal.messageId ?? null;
    try {
      await writeSignal(roomCode, 'message', {
        ...messageSignal,
        status: 'ended',
        messageText: messageSignal.messageText ?? null,
      });
      if (prevMessageId) {
        void clearMessageChunksBestEffort(roomCode, prevMessageId);
      }
    } catch (err) {
      setPairingError(
        formatSafeFirebaseError(err, 'Falha ao confirmar leitura da mensagem.'),
      );
    }
  };

  // Valores reais de bateria e Wi-Fi (nunca simulados)
  const batteryPercent =
    typeof telemetry?.batteryPercent === 'number'
      ? telemetry.batteryPercent
      : null;
  const batteryCharging = Boolean(telemetry?.batteryCharging);
  const wifiName = telemetry?.wifiName?.trim() || null;

  const isScreenActive =
    Boolean(rtc.localScreenStream) ||
    Boolean(rtc.remoteScreenStream) ||
    rtc.screenViewOpen ||
    screenSignal?.status === 'accepted';
  const isCameraActive =
    Boolean(rtc.localCallStream?.getVideoTracks().some((t) => t.enabled)) ||
    (callSignal?.type === 'video_call' && callSignal.status === 'accepted');
  const isMicActive =
    Boolean(rtc.localCallStream?.getAudioTracks().some((t) => t.enabled)) ||
    (callSignal?.type === 'audio_call' && callSignal.status === 'accepted');

  const hasIncomingMessage =
    messageSignal?.status === 'ringing' &&
    Boolean(user) &&
    messageSignal.toUid === user?.uid &&
    Boolean(messageSignal.messageText);
  const incomingSenderLabel = resolveIncomingMessageSenderLabel({
    fromUid: messageSignal?.fromUid,
    hostUid: room?.hostUid,
    guestName: room?.guestName,
    hostName: room?.hostName,
  });

  const hasIncomingScreen =
    screenSignal?.status === 'ringing' &&
    Boolean(user) &&
    screenSignal.toUid === user?.uid;
  const hasIncomingCall =
    callSignal?.status === 'ringing' &&
    Boolean(user) &&
    callSignal.toUid === user?.uid;

  return (
    <>
      <div
        data-pip-hide="true"
        style={
          notificationsOpen
            ? {
                paddingTop: 'max(3.75rem, calc(env(safe-area-inset-top) + 1.5rem))',
                paddingBottom: 'max(1.5rem, calc(env(safe-area-inset-bottom) + 0.75rem))',
              }
            : undefined
        }
        className={`bg-[#0A0C10] text-[#F2F4F8] flex flex-col px-5 ${
          notificationsOpen
            ? 'h-dvh overflow-hidden'
            : 'min-h-dvh items-center justify-center py-8'
        }`}
      >
        <div
          className={`w-full max-w-sm ${
            notificationsOpen
              ? 'mx-auto flex-1 flex flex-col gap-5 min-h-0'
              : 'space-y-6'
          }`}
        >
          {/* Topo compacto: notificações + GPS à esquerda + bateria + nome completo do Wi-Fi */}
          <header className="flex items-center justify-between gap-2.5 shrink-0 w-full">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setActiveModal((prev) =>
                    prev === 'notifications' ? null : 'notifications',
                  )
                }
                aria-pressed={notificationsOpen}
                aria-label={
                  notificationsOpen
                    ? 'Fechar notificações do dispositivo conectado'
                    : unreadNotifCount > 0
                      ? `Ver ${unreadNotifCount} notificações não lidas`
                      : 'Ver notificações do dispositivo conectado'
                }
                title="Notificações"
                className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer ${
                  notificationsOpen
                    ? 'bg-[#5C94FF]/15 border-[#5C94FF]/50 text-[#F2F4F8]'
                    : 'bg-[#141821] hover:bg-[#1A202C] border-white/[0.08] text-[#C5CDDC] hover:text-[#F2F4F8]'
                }`}
              >
                <Bell
                  className="w-4 h-4 text-[var(--color-accent)]"
                  aria-hidden="true"
                />
                {unreadNotifCount > 0 ? (
                  <span
                    data-testid="notif_unread_badge"
                    className="font-mono tabular-nums text-[11px] text-[#7AA8FF]"
                  >
                    {unreadNotifCount}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveModal((prev) =>
                    prev === 'location' ? null : 'location',
                  )
                }
                aria-pressed={locationOpen}
                aria-label="Ver localização do dispositivo conectado"
                title="Localização"
                className={`min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  locationOpen
                    ? 'bg-[#5C94FF]/15 border-[#5C94FF]/50 text-[#F2F4F8]'
                    : 'bg-[#141821] hover:bg-[#1A202C] border-white/[0.08] text-[#C5CDDC] hover:text-[#F2F4F8]'
                }`}
              >
                <MapPin
                  className="w-4 h-4 text-[var(--color-accent)]"
                  aria-hidden="true"
                />
              </button>

              {notificationsOpen ? (
                <button
                  type="button"
                  data-testid="blocked_notifications_button"
                  onClick={() => setShowBlockedNotifications((prev) => !prev)}
                  aria-pressed={showBlockedNotifications}
                  aria-label={
                    showBlockedNotifications
                      ? 'Voltar para notificações recebidas'
                      : 'Ver notificações bloqueadas e silenciadas'
                  }
                  title="Notificações bloqueadas"
                  className={`relative min-h-[44px] min-w-[44px] rounded-xl border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    showBlockedNotifications
                      ? 'bg-[#5C94FF]/15 border-[#5C94FF]/50 text-[#F2F4F8]'
                      : 'bg-[#141821] hover:bg-[#1A202C] border-white/[0.08] text-[#C5CDDC] hover:text-[#F2F4F8]'
                  }`}
                >
                  <BellOff
                    className="w-4 h-4 text-[var(--color-accent)]"
                    aria-hidden="true"
                  />
                </button>
              ) : null}
            </div>

            <div
              aria-label="Estado, bateria e Wi-Fi do dispositivo conectado"
              className="flex items-center justify-end gap-2.5 text-xs text-[#C5CDDC] min-w-0 flex-1 overflow-hidden"
            >
              <div className="flex items-center gap-[3px] min-w-0 justify-end">
                <span
                  className="inline-flex items-center justify-center w-4 h-4 shrink-0"
                  role="img"
                  aria-label={lockStatus.label}
                  title={lockStatus.label}
                >
                  <DeviceLockStatusIcon kind={lockStatus.kind} size="sm" />
                </span>

                <span
                  className="inline-flex items-center gap-1 min-w-0 justify-end"
                  title={
                    wifiName
                      ? `Wi-Fi conectado: ${wifiName}`
                      : 'Nome do Wi-Fi aguardando aparelho conectado'
                  }
                >
                  <span className="inline-flex items-center justify-center w-[19px] h-[19px] shrink-0">
                    <svg
                      viewBox="0 0 24 24"
                      className="w-[19px] h-[19px] shrink-0 text-[var(--color-accent)]"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M1.22 8.44A15.8 15.8 0 0 1 22.78 8.44L20.59 10.78A12.6 12.6 0 0 0 3.41 10.78Z" />
                      <path d="M4.77 12.25A10.6 10.6 0 0 1 19.23 12.25L17.05 14.59A7.4 7.4 0 0 0 6.95 14.59Z" />
                      <path d="M12 20L8.32 16.05A5.4 5.4 0 0 1 15.68 16.05Z" />
                    </svg>
                  </span>
                  <span className="min-w-0 max-w-[110px] sm:max-w-[160px] truncate whitespace-nowrap text-white text-right leading-tight">
                    {wifiName ?? '—'}
                  </span>
                </span>
              </div>

              <span className="inline-flex items-center gap-[1px] shrink-0">
                <span
                  className="inline-flex items-center justify-center h-4 shrink-0"
                  role="img"
                  aria-label={
                    batteryPercent !== null
                      ? `Bateria do aparelho conectado: ${batteryPercent}%${batteryCharging ? ' (carregando)' : ''}`
                      : 'Bateria aguardando leitura do outro aparelho'
                  }
                  title={
                    batteryPercent !== null
                      ? `Bateria do aparelho conectado: ${batteryPercent}%${batteryCharging ? ' (carregando)' : ''}`
                      : 'Bateria aguardando leitura do outro aparelho'
                  }
                >
                  <svg
                    viewBox="0 0 28 16"
                    className="w-7 h-4 text-[var(--color-accent)] shrink-0"
                    fill="none"
                    aria-hidden="true"
                  >
                    <rect
                      x="1.25"
                      y="2.25"
                      width="22.5"
                      height="11.5"
                      rx="2.5"
                      stroke="currentColor"
                      strokeWidth="1.75"
                    />
                    <rect
                      x="24.5"
                      y="5.75"
                      width="2"
                      height="4.5"
                      rx="0.8"
                      fill="currentColor"
                    />
                    <text
                      x="12.5"
                      y="8.4"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="currentColor"
                      fontSize={batteryPercent === 100 ? '7.4' : '8.5'}
                      fontWeight="700"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                    >
                      {batteryPercent !== null ? String(batteryPercent) : '--'}
                    </text>
                  </svg>
                </span>
                {batteryCharging ? (
                  <span
                    className="inline-flex items-center justify-center w-3 h-4 shrink-0"
                    role="img"
                    aria-label="Carregando"
                    title="Carregando"
                  >
                    <svg
                      viewBox="0 0 16 24"
                      className="w-3 h-3.5 text-[var(--color-accent)] shrink-0"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        d="M11.6 0.8L0.8 10.4L5.4 11.3L1.4 17.4L5.5 18.1L3.4 23.5L14.8 13.5L9.8 12.4L13.9 6.5L9.8 5.7Z"
                        stroke="currentColor"
                        strokeWidth="0.4"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                ) : null}
              </span>
            </div>
          </header>

          {/* Mensagem recebida em destaque bem no meio da tela */}
          {hasIncomingMessage ? (
            <div
              role="alertdialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
            >
              <div className="w-full max-w-sm rounded-3xl bg-[#141A26] border border-[#5C94FF]/60 p-7 text-center space-y-5 shadow-2xl">
                <p className="text-xs font-medium text-[#7AA8FF]">
                  {incomingSenderLabel}
                </p>
                <p className="text-xl font-semibold text-[#F2F4F8] leading-snug break-words">
                  {messageSignal!.messageText}
                </p>
                <button
                  type="button"
                  onClick={() => void handleDismissMessage()}
                  className="w-full min-h-[48px] rounded-2xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          ) : null}

          {/* Painel de notificações ocupando toda a área abaixo do cabeçalho */}
          {notificationsOpen ? (
            <section
              aria-label="Notificações"
              className="flex-1 flex flex-col min-h-0 rounded-2xl bg-[#11141B] border border-white/[0.08] overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-white/[0.07] shrink-0 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (showBlockedNotifications) {
                      setShowBlockedNotifications(false);
                    } else {
                      setActiveModal(null);
                    }
                  }}
                  aria-label="Voltar"
                  title="Voltar"
                  className="min-h-[44px] min-w-[44px] rounded-xl text-[#C5CDDC] hover:text-[#F2F4F8] hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
                {showBlockedNotifications ? (
                  <span className="text-xs font-semibold text-[#E2E6EF] truncate">
                    Notificações bloqueadas
                  </span>
                ) : null}
                <button
                  type="button"
                  data-testid={
                    showBlockedNotifications
                      ? 'clear_blocked_notifications_button'
                      : 'clear_all_notifications_button'
                  }
                  disabled={
                    clearingNotifications ||
                    (showBlockedNotifications
                      ? silencedNotifications.length === 0
                      : visibleNotifications.length === 0)
                  }
                  onClick={() =>
                    void handleClearNotifications(
                      showBlockedNotifications ? silencedNotifications : visibleNotifications,
                    )
                  }
                  aria-label={
                    showBlockedNotifications
                      ? 'Apagar todas as notificações silenciadas'
                      : 'Apagar todas as notificações'
                  }
                  title={
                    showBlockedNotifications
                      ? 'Apagar todas as notificações silenciadas'
                      : 'Apagar todas as notificações'
                  }
                  className="ml-auto min-h-[44px] min-w-[44px] rounded-xl text-[#C5CDDC] hover:text-red-400 hover:bg-red-500/10 inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                {showBlockedNotifications ? (
                  <BlockedNotificationsBody
                    blockedApps={blockedNotifApps}
                    silencedItems={silencedNotifications}
                    onUnblockApp={handleUnblockNotificationApp}
                    onDelete={async (id) => {
                      if (!roomCode) return;
                      await deleteNotificationItem(roomCode, id);
                    }}
                  />
                ) : (
                  <NotificationsModalBody
                    isPaired={isPaired}
                    items={visibleNotifications}
                    loading={notificationsLoading}
                    error={notificationsError}
                    onBlockApp={handleBlockNotificationApp}
                    onDelete={async (id) => {
                      if (!roomCode) return;
                      await deleteNotificationItem(roomCode, id);
                    }}
                  />
                )}
              </div>
            </section>
          ) : (
            <>
              {/* Pedido recebido de transmissão de tela */}
              {hasIncomingScreen ? (
                <div className="rounded-2xl bg-[#141A26] border border-[#5C94FF]/45 p-4 space-y-3">
                  <p className="text-sm font-medium text-[#F2F4F8]">
                    O aparelho conectado pediu transmissão de tela.
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void rtc.handleRejectScreen()}
                      className="min-h-[44px] rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] cursor-pointer"
                    >
                      Recusar
                    </button>
                    <button
                      type="button"
                      onClick={() => void rtc.handleStartLocalScreen()}
                      className="min-h-[44px] rounded-xl bg-[#5C94FF] text-[#070A10] text-xs font-semibold cursor-pointer"
                    >
                      Permitir
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Pedido recebido de câmera ou microfone */}
              {hasIncomingCall ? (
                <div className="rounded-2xl bg-[#141A26] border border-[#5C94FF]/45 p-4 space-y-3">
                  <p className="text-sm font-medium text-[#F2F4F8]">
                    {callSignal!.type === 'video_call'
                      ? 'Pedido de câmera (vídeo).'
                      : 'Pedido de microfone (áudio).'}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => void rtc.handleRejectCall()}
                      className="min-h-[44px] rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] cursor-pointer"
                    >
                      Recusar
                    </button>
                    <button
                      type="button"
                      onClick={() => void rtc.handleAcceptCall()}
                      className="min-h-[44px] rounded-xl bg-[#5C94FF] text-[#070A10] text-xs font-semibold cursor-pointer"
                    >
                      Permitir
                    </button>
                  </div>
                </div>
              ) : null}

              {/* 4 quadrados médios: 2 em cima e 2 em baixo */}
              <main
                aria-label="Ações principais"
                className="grid grid-cols-2 gap-3.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isPaired && isLockStatusNeedingRecovery(lockStatus.kind)) {
                      lockRecovery.triggerNow('manual_transmission_click');
                    }
                    setActiveModal('screen');
                  }}
                  className={`min-h-[126px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer ${
                    isScreenActive
                      ? 'bg-[#5C94FF]/12 border-[#5C94FF]/50 text-[#F2F4F8]'
                      : 'bg-[#11141B] hover:bg-[#171B24] border-white/[0.08] text-[#E2E6EF]'
                  }`}
                >
                  <Monitor
                    className="w-6 h-6 text-[var(--color-accent)]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium leading-snug">
                    Transmissão
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('camera')}
                  className={`min-h-[126px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer ${
                    isCameraActive
                      ? 'bg-[#5C94FF]/12 border-[#5C94FF]/50 text-[#F2F4F8]'
                      : 'bg-[#11141B] hover:bg-[#171B24] border-white/[0.08] text-[#E2E6EF]'
                  }`}
                >
                  <Camera
                    className="w-6 h-6 text-[var(--color-accent)]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium leading-snug">Câmera</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('mic')}
                  className={`min-h-[126px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer ${
                    isMicActive
                      ? 'bg-[#5C94FF]/12 border-[#5C94FF]/50 text-[#F2F4F8]'
                      : 'bg-[#11141B] hover:bg-[#171B24] border-white/[0.08] text-[#E2E6EF]'
                  }`}
                >
                  <Mic
                    className="w-6 h-6 text-[var(--color-accent)]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium leading-snug">Microfone</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('message')}
                  className="min-h-[126px] rounded-2xl bg-[#11141B] hover:bg-[#171B24] border border-white/[0.08] p-4 flex flex-col items-center justify-center gap-2.5 text-center text-[#E2E6EF] transition-colors cursor-pointer"
                >
                  <MessageSquare
                    className="w-6 h-6 text-[var(--color-accent)]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium leading-snug">
                    Mensagem
                  </span>
                </button>
              </main>

              {/* Botão exclusivo do YouTube integrado com sincronização H/E */}
              <button
                type="button"
                data-testid="open_youtube_button"
                onClick={() => yt.openBrowser()}
                aria-label="Abrir YouTube integrado"
                className={`w-full min-h-[56px] rounded-2xl border px-4 flex items-center justify-center gap-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  yt.isSessionOverlayVisible
                    ? 'bg-red-500/12 border-red-500/45 text-[#F2F4F8]'
                    : 'bg-[#11141B] hover:bg-[#171B24] border-white/[0.08] text-[#E2E6EF]'
                }`}
              >
                <Youtube
                  className="w-5 h-5 text-red-500 shrink-0"
                  aria-hidden="true"
                />
                <span>YouTube</span>
              </button>

              {/* Área de login Google → código de pareamento e status honesto */}
              <section className="pt-1 space-y-3">
                {!authReady ? (
                  <p className="text-center text-xs text-[#7C879C]">
                    Carregando…
                  </p>
                ) : !user ? (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleSignIn()}
                    className="w-full min-h-[48px] px-5 rounded-2xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Entrar com Google</span>
                  </button>
                ) : (
                  <div className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-4 space-y-3">
                    <div className="space-y-1.5 min-w-0">
                      {isPaired ? (
                        <div
                          className="flex items-center gap-2 min-w-0"
                          title={presence.detail}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              presence.status === 'sinal_recente'
                                ? 'bg-emerald-400'
                                : presence.status === 'offline_local'
                                  ? 'bg-rose-400'
                                  : presence.status === 'aguardando_app_e' ||
                                      presence.status === 'sem_sinal_recente'
                                    ? 'bg-amber-300'
                                    : 'bg-[#5C94FF]/70'
                            }`}
                            aria-label={presence.label}
                          />
                          <p className="text-xs text-white truncate">
                            {role === 'E'
                              ? 'Conectado'
                              : `Vinculado a ${room?.guestName?.trim() || 'outro aparelho'}`}
                          </p>
                        </div>
                      ) : null}

                      <div className="flex items-center gap-0 min-w-0 flex-wrap">
                        <p className="font-mono text-2xl font-medium tracking-[0.14em] text-[#F2F4F8] break-all">
                          {roomCode ?? '—'}
                        </p>

                        {roomCode ? (
                          <button
                            type="button"
                            onClick={() => void handleCopyCode()}
                            aria-label={
                              copiedCode
                                ? 'Código de pareamento copiado'
                                : 'Copiar código de pareamento'
                            }
                            title={copiedCode ? 'Copiado' : 'Copiar'}
                            className="min-h-[48px] min-w-[48px] -my-2 -ml-1.5 inline-flex items-center justify-center shrink-0 bg-transparent border-0 p-0 cursor-pointer"
                          >
                            {copiedCode ? (
                              <Check
                                className="w-4 h-4 text-[var(--color-accent)]"
                                aria-hidden="true"
                              />
                            ) : (
                              <Copy
                                className="w-4 h-4 text-[var(--color-accent)]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-white/[0.06] text-xs">
                      {isPaired ? (
                        confirmUnpair ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={unpairBusy}
                              onClick={() => void handleUnpair()}
                              className="min-h-[36px] px-2.5 rounded-lg bg-rose-500/90 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {unpairBusy ? 'Saindo…' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              disabled={unpairBusy}
                              onClick={() => setConfirmUnpair(false)}
                              className="min-h-[36px] px-2 rounded-lg text-[#9AA5B8] hover:text-[#F2F4F8] text-[11px] cursor-pointer"
                            >
                              Voltar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmUnpair(true);
                              setConfirmSignOut(false);
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1.5 text-[#9AA5B8] hover:text-[#F2F4F8] cursor-pointer"
                          >
                            <Unlink className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                            <span>Desvincular</span>
                          </button>
                        )
                      ) : (
                        <span className="text-[#7C879C]">
                          Pronto para parear
                        </span>
                      )}

                      {confirmSignOut ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={signOutBusy}
                            onClick={() => void handleSignOut()}
                            className="min-h-[36px] px-2.5 rounded-lg bg-rose-500/90 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {signOutBusy ? 'Saindo…' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            disabled={signOutBusy}
                            onClick={() => setConfirmSignOut(false)}
                            className="min-h-[36px] px-2 rounded-lg text-[#9AA5B8] hover:text-[#F2F4F8] text-[11px] cursor-pointer"
                          >
                            Voltar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmSignOut(true);
                            setConfirmUnpair(false);
                          }}
                          className="min-h-[36px] inline-flex items-center gap-1.5 text-[#7C879C] hover:text-[#F2F4F8] cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                          <span>Sair</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {pairingError ? (
                  <p className="text-xs text-amber-300 text-center break-words">
                    {pairingError}
                  </p>
                ) : null}
              </section>

              <div className="flex items-center justify-center">
                <PWAInstallButton compact />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Tela dedicada de localização (GPS do aparelho E) */}
      {locationOpen ? (
        <LocationScreen
          peerLabel={room?.guestName?.trim() || 'Outro aparelho'}
          location={locationStatus}
          onBack={() => setActiveModal(null)}
          onRefreshLocation={isPaired ? () => void handleRefreshLocation() : undefined}
          refreshingLocation={refreshingLocation}
          refreshFeedback={locationRefreshFeedback}
        />
      ) : null}

      {/* Modais simples sob demanda */}
      {activeModal === 'screen' && !rtc.screenViewOpen ? (
        <SimpleModal
          title="Transmissão"
          draggableSheet
          onClose={() => setActiveModal(null)}
        >
          <ScreenModalBody
            isPaired={isPaired}
            canRequestMedia={canRequestRemoteMedia}
            lockBlockedReason={lockStatus.detail}
            lockStatusKind={lockStatus.kind}
            lockStatusLabel={lockStatus.label}
            role={role}
            myUid={user?.uid ?? null}
            screenSignal={screenSignal}
            remoteScreenStream={rtc.screenStreamReady ? rtc.remoteScreenStream : null}
            screenConnPhase={rtc.screenConnPhase}
            hasTurnServer={rtc.hasTurnServer}
            screenError={rtc.screenError}
            onRequestScreen={rtc.handleRequestScreen}
            onStartLocalScreen={rtc.handleStartLocalScreen}
            onStopScreen={rtc.handleStopScreen}
          />
        </SimpleModal>
      ) : null}

      {rtc.screenViewOpen ? (
        <FullscreenScreenViewer
          stream={rtc.remoteScreenStream}
          label="Transmissão em tela cheia"
          isScreenShare
          isRemoteLocked={lockStatus.kind === 'locked'}
          lockStatusLabel={lockStatus.label}
          recoveryState={rtc.screenRecoveryState}
          onFramesConfirmed={rtc.confirmScreenFramesRecovered}
          onGetInboundFramesDecoded={rtc.getScreenInboundVideoStats}
          onRetryReconnect={() => void rtc.retryScreenConnection()}
          isInPictureInPicture={isInPip}
          pipSupported={pipSupported}
          onVideoDimensionsChange={handleVideoDimensionsChange}
          onEnterPip={(w, h) => {
            if (w && h && w > 0 && h > 0) {
              screenVideoAspectRef.current = { width: w, height: h };
            }
            const dims = screenVideoAspectRef.current;
            void enterNativePictureInPicture({
              aspectWidth: dims.width,
              aspectHeight: dims.height,
            });
          }}
          messageSignal={messageSignal}
          myUid={user?.uid ?? null}
          onSendMessage={handleSendMessage}
          onCancelPendingMessage={handleCancelPendingMessage}
          localStream={rtc.localCallStream}
          micMuted={!rtc.screenShareMicActive}
          onToggleMic={handleToggleScreenShareMicWithPermissions}
          controlsReady={rtc.callDataChannelState === 'open'}
          onSwitchCamera={rtc.handleSwitchCamera}
          remoteCameraStream={rtc.remoteCallStream}
          remoteCameraPipActive={rtc.screenShareCameraActive}
          onToggleRemoteCameraPip={() => void rtc.handleToggleScreenShareCamera()}
          remoteControlAvailable={rtc.remoteControlAvailable}
          remoteControlFeedback={rtc.remoteControlFeedback}
          onSendRemoteTouch={rtc.sendScreenRemoteCommand}
          connectionPhase={rtc.screenConnPhase}
          onExit={() => void rtc.handleStopScreen()}
        />
      ) : null}

      {(activeModal === 'camera' && !isCameraViewOpen) ||
      activeModal === 'mic' ? (
        <SimpleModal
          title={activeModal === 'camera' ? 'Câmera' : 'Microfone'}
          draggableSheet
          onClose={() => setActiveModal(null)}
        >
          <MediaModalBody
            mode={activeModal}
            isPaired={isPaired}
            canRequestMedia={true}
            lockBlockedReason={null}
            lockStatusKind={lockStatus.kind}
            lockStatusLabel={lockStatus.label}
            myUid={user?.uid ?? null}
            callSignal={callSignal}
            localStream={rtc.localCallStream}
            remoteStream={
              activeModal === 'camera'
                ? rtc.cameraStreamReady
                  ? rtc.remoteCallStream
                  : null
                : rtc.remoteCallStream
            }
            connPhase={rtc.callConnPhase}
            callDurationSec={rtc.callDurationSec}
            hasTurnServer={rtc.hasTurnServer}
            micMuted={rtc.micMuted}
            cameraMuted={rtc.cameraMuted}
            callError={rtc.callError}
            onStartCall={handleStartCallWithPermissions}
            onEndCall={rtc.handleEndCall}
            onToggleMic={rtc.handleToggleMic}
            onToggleCamera={rtc.handleToggleCamera}
            useExternalAudioElement={activeModal === 'mic'}
            externalAudioBlocked={bgAudioBlocked}
            onUnlockExternalAudio={handleUnlockBgAudio}
          />
        </SimpleModal>
      ) : null}

      {isCameraViewOpen ? (
        <FullscreenScreenViewer
          stream={rtc.remoteCallStream}
          label="Câmera em tela cheia"
          showCameraControls
          recoveryState={rtc.cameraRecoveryState}
          onFramesConfirmed={rtc.confirmCameraFramesRecovered}
          onGetInboundFramesDecoded={rtc.getCameraInboundVideoStats}
          onRetryReconnect={() => void rtc.retryCameraConnection()}
          isInPictureInPicture={isInPip}
          pipSupported={pipSupported}
          onVideoDimensionsChange={handleCameraVideoDimensionsChange}
          onEnterPip={(w, h) => {
            if (w && h && w > 0 && h > 0) {
              cameraVideoAspectRef.current = { width: w, height: h };
            }
            const dims = cameraVideoAspectRef.current;
            void enterNativePictureInPicture({
              aspectWidth: dims.width,
              aspectHeight: dims.height,
            });
          }}
          messageSignal={messageSignal}
          myUid={user?.uid ?? null}
          onSendMessage={handleSendMessage}
          onCancelPendingMessage={handleCancelPendingMessage}
          controlsReady={rtc.callDataChannelState === 'open'}
          controlFeedback={rtc.controlFeedback}
          connectionPhase={rtc.callConnPhase}
          localStream={rtc.localCallStream}
          localFacingMode={rtc.localFacingMode}
          micMuted={rtc.micMuted}
          onToggleMic={rtc.handleToggleMic}
          hasLocalCamera={Boolean(rtc.localCallStream?.getVideoTracks().length)}
          switchingLocalCamera={rtc.switchingLocalCamera}
          onSwitchLocalCamera={() => void rtc.handleSwitchLocalCamera()}
          localCameraMuted={rtc.cameraMuted}
          onToggleLocalCamera={rtc.handleToggleCamera}
          onSwitchCamera={rtc.handleSwitchCamera}
          onExit={() => void rtc.handleEndCall()}
        />
      ) : null}

      {activeModal === 'message' ? (
        <SimpleModal
          title="Mensagem"
          draggableSheet
          onClose={() => setActiveModal(null)}
        >
          <MessageModalBody
            isPaired={isPaired}
            myUid={user?.uid ?? null}
            messageSignal={messageSignal}
            lastSentMessage={lastSentMessage}
            onSendMessage={handleSendMessage}
            onCancelPendingMessage={handleCancelPendingMessage}
          />
        </SimpleModal>
      ) : null}

      {permissionGuidance ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={permissionGuidance.title}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#11141B] border border-white/[0.12] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#5C94FF]/15 border border-[#5C94FF]/30 flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5 text-[#5C94FF]" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#F2F4F8]">
                  {permissionGuidance.title}
                </h2>
                <p className="text-xs text-[#9AA5B8] leading-relaxed">
                  {permissionGuidance.description}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {permissionGuidance.permanentlyDenied ? (
                <button
                  type="button"
                  onClick={() => {
                    void openNativeAppSettings(permissionGuidance.settingsTarget);
                  }}
                  className="w-full min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
                >
                  Abrir Configurações
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPermissionGuidance(null)}
                className="w-full min-h-[44px] rounded-xl text-xs font-medium text-[#8D98AD] hover:text-[#E2E6EF] cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showNotifPrompt && notifPermission === 'default' && !permissionGuidance ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ativar notificações"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#11141B] border border-white/[0.12] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#5C94FF]/15 border border-[#5C94FF]/30 flex items-center justify-center shrink-0">
                <Bell className="w-5 h-5 text-[#5C94FF]" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-[#F2F4F8]">
                  Ativar notificações
                </h2>
                <p className="text-xs text-[#9AA5B8] leading-relaxed">
                  Ative para receber avisos aqui sempre que uma nova notificação chegar no aparelho E.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleRequestNotifPermission()}
                className="w-full min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
              >
                Ativar notificações
              </button>
              <button
                type="button"
                onClick={handleDismissNotifPrompt}
                className="w-full min-h-[44px] rounded-xl text-xs font-medium text-[#8D98AD] hover:text-[#E2E6EF] cursor-pointer"
              >
                Agora não
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Navegador oficial do YouTube (suporta login oficial em accounts.google.com via Custom Tabs e reprodução conjunta) */}
      {yt.browserOpen ? (
        <YouTubeBrowserView
          key={yt.browserOpenSeq}
          isPaired={isPaired}
          phase={yt.browserAuthPhase}
          authExpiresAtMs={yt.browserAuthExpiresAtMs}
          onSelectVideo={yt.requestVideoAuthorization}
          onCancelPendingAuth={() => void yt.cancelPendingAuthorization()}
          onRetryAuth={() => void yt.retryAuthorization()}
          onDismissOutcome={yt.dismissOutcome}
          onClose={yt.closeBrowser}
        />
      ) : null}

      {/* Prompt de autorização recebido ("Quer assistir a um vídeo?") */}
      {yt.incomingAuthSignal ? (
        <YouTubeIncomingPrompt
          signal={yt.incomingAuthSignal}
          onAccept={() => void yt.respondIncomingAuth(true)}
          onReject={() => void yt.respondIncomingAuth(false)}
        />
      ) : null}

      {/* Player oficial sincronizado do YouTube (casinha interna + Miniplayer PiP oficial) */}
      <YouTubePlayerView
        phase={yt.phase}
        video={yt.selectedVideo}
        isMinimized={yt.isMinimized}
        isInPip={isInPip}
        authSecondsLeft={yt.authSecondsLeft}
        authExpiresAtMs={yt.authExpiresAtMs}
        suppressStatusModal={yt.browserOpen && isNativeAndroid()}
        errorMessage={yt.errorMessage}
        connectionWarning={yt.connectionWarning}
        hReady={yt.hReady}
        eReady={yt.eReady}
        isPlaying={yt.isPlaying}
        currentPositionSec={yt.currentPositionSec}
        actualQuality={yt.actualQuality}
        remoteCommand={yt.remoteCommand}
        onToggleMinimize={yt.toggleMinimize}
        onOpenBrowser={yt.openBrowserFromPlayer}
        onExpandFromBrowser={yt.expandFromBrowser}
        onRetryAuth={() => void yt.retryAuthorization()}
        onCancelPendingAuth={() => void yt.cancelPendingAuthorization()}
        onEndSession={() => void yt.endSession()}
        onDismissOutcome={yt.dismissOutcome}
        onPlayerReady={() => void yt.reportPlayerReady()}
        onLocalPlay={(pos) => void yt.reportLocalPlay(pos)}
        onLocalPause={(pos) => void yt.reportLocalPause(pos)}
        onLocalSeek={(pos) => void yt.reportLocalSeek(pos)}
        onLocalVideoChanged={(vid, title) => void yt.reportLocalVideoChanged(vid, title)}
        onLocalProgress={yt.reportLocalProgress}
        onLocalQuality={yt.reportLocalQuality}
        onPlayerError={(code, message) => void yt.reportPlayerError(code, message)}
      />

      <audio
        ref={bgAudioRef}
        autoPlay
        playsInline
        data-testid="persistent_audio_call_element"
        className="hidden"
      />

      <OfflineBanner />
    </>
  );
}
