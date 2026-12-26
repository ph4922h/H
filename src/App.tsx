/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  Battery,
  BatteryCharging,
  Bell,
  Camera,
  Check,
  Copy,
  LogIn,
  LogOut,
  MessageSquare,
  Mic,
  Monitor,
  ShieldCheck,
  Unlink,
  Wifi,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FullscreenScreenViewer } from './components/FullscreenScreenViewer';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { PrivacyDrawer } from './components/PrivacyDrawer';
import {
  MediaModalBody,
  MessageModalBody,
  NotificationsModalBody,
  ScreenModalBody,
  SimpleModal,
  type ActiveModalType,
} from './components/SimpleActionModals';
import {
  auth,
  formatSafeFirebaseError,
  testFirestoreConnection,
} from './lib/firebase';
import {
  dismissNotificationPrompt,
  getNotificationPermission,
  isNotificationPromptDismissed,
  requestLocalNotificationPermission,
  showIncomingDeviceNotification,
  type LocalNotificationPermission,
} from './lib/notifications';
import {
  createPairingRoom,
  deleteNotificationItem,
  ensureHostRoomForUser,
  signInWithGoogle,
  signOutUser,
  subscribeNotifications,
  subscribeRoom,
  subscribeTelemetry,
  unpairRoom,
  type DeviceNotificationDoc,
  type DeviceRole,
  type PairingRoomDoc,
  type TelemetryDoc,
} from './services/roomService';
import {
  DEFAULT_RTC_CONFIGURATION,
  addIceCandidate,
  clearCandidates,
  subscribeRemoteCandidates,
  subscribeSignal,
  writeSignal,
  type SignalDoc,
} from './services/webrtcService';

export default function App() {
  const [activeModal, setActiveModal] = useState<ActiveModalType>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const notificationsOpen = activeModal === 'notifications';

  useEffect(() => {
    if (!notificationsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveModal(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notificationsOpen]);

  // Firebase Auth e sala privada (H e E)
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<DeviceRole | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<PairingRoomDoc | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryDoc | null>(null);

  const [authBusy, setAuthBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // WebRTC: chamadas (câmera e microfone)
  const [callSignal, setCallSignal] = useState<SignalDoc | null>(null);
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(
    null,
  );
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(
    null,
  );
  const [cameraStreamReady, setCameraStreamReady] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraMuted, setCameraMuted] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);
  const callPcRef = useRef<RTCPeerConnection | null>(null);
  const callDataChannelRef = useRef<RTCDataChannel | null>(null);
  const callCandidatesUnsubRef = useRef<(() => void) | null>(null);

  // WebRTC: transmissão de tela
  const [screenSignal, setScreenSignal] = useState<SignalDoc | null>(null);
  const [localScreenStream, setLocalScreenStream] =
    useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] =
    useState<MediaStream | null>(null);
  const [screenStreamReady, setScreenStreamReady] = useState(false);
  const [screenError, setScreenError] = useState<string | null>(null);
  const screenPcRef = useRef<RTCPeerConnection | null>(null);
  const screenCandidatesUnsubRef = useRef<(() => void) | null>(null);

  // Mensagem direta na tela e notificações de E
  const [messageSignal, setMessageSignal] = useState<SignalDoc | null>(null);
  const [lastSentMessage, setLastSentMessage] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<DeviceNotificationDoc[]>([]);
  const seenNotificationIdsRef = useRef<Set<string> | null>(null);
  const [notifPermission, setNotifPermission] =
    useState<LocalNotificationPermission>(() => getNotificationPermission());
  const [showNotifPrompt, setShowNotifPrompt] = useState<boolean>(
    () =>
      getNotificationPermission() === 'default' &&
      !isNotificationPromptDismissed(),
  );

  const handleRequestNotifPermission = async () => {
    const result = await requestLocalNotificationPermission();
    setNotifPermission(result);
    if (result !== 'default') {
      setShowNotifPrompt(false);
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

  // Inscrição em telemetria, sinais e notificações quando pareado
  useEffect(() => {
    if (!authReady || !user || !roomCode || !isPaired) {
      setTelemetry(null);
      setCallSignal(null);
      setScreenSignal(null);
      setMessageSignal(null);
      setNotifications([]);
      seenNotificationIdsRef.current = null;
      return;
    }
    const u1 = subscribeTelemetry(roomCode, setTelemetry, (err) => {
      setPairingError(
        formatSafeFirebaseError(
          err,
          'Erro ao sincronizar telemetria do aparelho E.',
        ),
      );
    });
    const u2 = subscribeSignal(roomCode, 'call', setCallSignal, (err) => {
      setCallError(
        formatSafeFirebaseError(err, 'Erro na sinalização de chamada.'),
      );
    });
    const u3 = subscribeSignal(roomCode, 'screen', setScreenSignal, (err) => {
      setScreenError(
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
        if (seenNotificationIdsRef.current === null) {
          // Primeira leitura: registra IDs existentes sem disparar alertas antigos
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
            void showIncomingDeviceNotification(item);
          });
      },
      (err) => {
        setPairingError(
          formatSafeFirebaseError(
            err,
            'Erro ao acompanhar notificações de E.',
          ),
        );
      },
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [authReady, user, roomCode, isPaired]);

  const cleanupCallMedia = useCallback(() => {
    callCandidatesUnsubRef.current?.();
    callCandidatesUnsubRef.current = null;
    callDataChannelRef.current?.close();
    callDataChannelRef.current = null;
    callPcRef.current?.close();
    callPcRef.current = null;
    setLocalCallStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setRemoteCallStream(null);
    setCameraStreamReady(false);
    setTorchOn(false);
    setMicMuted(false);
    setCameraMuted(false);
  }, []);

  const cleanupScreenMedia = useCallback(() => {
    screenCandidatesUnsubRef.current?.();
    screenCandidatesUnsubRef.current = null;
    screenPcRef.current?.close();
    screenPcRef.current = null;
    setLocalScreenStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setRemoteScreenStream(null);
    setScreenStreamReady(false);
  }, []);

  useEffect(() => {
    return () => {
      cleanupCallMedia();
      cleanupScreenMedia();
    };
  }, [cleanupCallMedia, cleanupScreenMedia]);

  // Aplicar SDP answer em chamadas
  useEffect(() => {
    const pc = callPcRef.current;
    if (!pc || !callSignal || !user) return;
    if (
      callSignal.status === 'accepted' &&
      callSignal.fromUid === user.uid &&
      callSignal.answerSdp &&
      !pc.currentRemoteDescription
    ) {
      void pc
        .setRemoteDescription({ type: 'answer', sdp: callSignal.answerSdp })
        .catch(() => {});
    }
    if (callSignal.status === 'ended' || callSignal.status === 'rejected') {
      cleanupCallMedia();
    }
  }, [callSignal, user, cleanupCallMedia]);

  // Aplicar SDP answer na transmissão de tela
  useEffect(() => {
    const pc = screenPcRef.current;
    if (!pc || !screenSignal || !user) return;
    if (
      screenSignal.status === 'accepted' &&
      screenSignal.toUid === user.uid &&
      screenSignal.answerSdp &&
      !pc.currentRemoteDescription
    ) {
      void pc
        .setRemoteDescription({ type: 'answer', sdp: screenSignal.answerSdp })
        .catch(() => {});
    }
    if (screenSignal.status === 'ended' || screenSignal.status === 'rejected') {
      cleanupScreenMedia();
    }
  }, [screenSignal, user, cleanupScreenMedia]);

  // Quando H recebe oferta de tela autorizada por E
  useEffect(() => {
    if (
      !roomCode ||
      !user ||
      !screenSignal ||
      screenSignal.status !== 'accepted' ||
      screenSignal.toUid !== user.uid ||
      !screenSignal.offerSdp ||
      screenSignal.answerSdp ||
      screenPcRef.current
    ) {
      return;
    }

    const offerSdp = screenSignal.offerSdp;

    const connectReceiver = async () => {
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;

      const inbound = new MediaStream();
      setRemoteScreenStream(inbound);
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => inbound.addTrack(track));
        if (inbound.getVideoTracks().length > 0) {
          setScreenStreamReady(true);
          setActiveModal((prev) => (prev === 'screen' ? null : prev));
        }
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'screen', user.uid, event.candidate);
        }
      };

      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      screenCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'screen',
        user.uid,
        (candidate) => void pc.addIceCandidate(candidate).catch(() => {}),
      );

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await writeSignal(roomCode, 'screen', {
        type: 'screen_share',
        status: 'accepted',
        fromUid: screenSignal.fromUid,
        toUid: screenSignal.toUid,
        offerSdp,
        answerSdp: answer.sdp ?? null,
      });
    };

    void connectReceiver().catch(() => {
      setScreenError('Não foi possível conectar à transmissão de tela.');
    });
  }, [roomCode, screenSignal, user]);

  const peerUid = useMemo(() => {
    if (!room || !user) return null;
    return room.hostUid === user.uid ? room.guestUid : room.hostUid;
  }, [room, user]);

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
    cleanupCallMedia();
    cleanupScreenMedia();
    await signOutUser();
  };

  const handleUnpair = async () => {
    if (!roomCode || !user) return;
    setPairingError(null);
    cleanupCallMedia();
    cleanupScreenMedia();
    try {
      await unpairRoom(roomCode, user.uid);
      setTelemetry(null);
      setCallSignal(null);
      setScreenSignal(null);
      setMessageSignal(null);
      setNotifications([]);
      seenNotificationIdsRef.current = null;
      setLastSentMessage(null);
    } catch (error) {
      setPairingError(
        formatSafeFirebaseError(
          error,
          'Não foi possível desvincular a sala agora.',
        ),
      );
    }
  };

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  // Chamadas (câmera e microfone)
  const handleStartCall = async (type: 'audio_call' | 'video_call') => {
    if (!roomCode || !user || !peerUid) return;
    setCallError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === 'video_call',
      });
      setLocalCallStream(stream);
      await clearCandidates(roomCode, 'call');
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      callPcRef.current = pc;
      callDataChannelRef.current = pc.createDataChannel('controls');
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const inbound = new MediaStream();
      setRemoteCallStream(inbound);
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => inbound.addTrack(track));
        if (type === 'video_call' && inbound.getVideoTracks().length > 0) {
          setCameraStreamReady(true);
          setActiveModal((prev) => (prev === 'camera' ? null : prev));
        }
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'call', user.uid, event.candidate);
        }
      };

      callCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'call',
        user.uid,
        (candidate) => void pc.addIceCandidate(candidate).catch(() => {}),
      );

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await writeSignal(roomCode, 'call', {
        type,
        status: 'ringing',
        fromUid: user.uid,
        toUid: peerUid,
        offerSdp: offer.sdp ?? null,
        answerSdp: null,
      });
    } catch {
      cleanupCallMedia();
      setCallError(
        'Permissão negada ou dispositivo sem suporte para câmera/microfone.',
      );
    }
  };

  const handleAcceptCall = async () => {
    if (!roomCode || !user || !callSignal?.offerSdp) return;
    setCallError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callSignal.type === 'video_call',
      });
      setLocalCallStream(stream);
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      callPcRef.current = pc;
      pc.ondatachannel = (event) => {
        if (event.channel.label === 'controls') {
          callDataChannelRef.current = event.channel;
        }
      };
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const inbound = new MediaStream();
      setRemoteCallStream(inbound);
      pc.ontrack = (event) => {
        event.streams[0]?.getTracks().forEach((track) => inbound.addTrack(track));
        if (
          callSignal.type === 'video_call' &&
          inbound.getVideoTracks().length > 0
        ) {
          setCameraStreamReady(true);
          setActiveModal((prev) => (prev === 'camera' ? null : prev));
        }
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'call', user.uid, event.candidate);
        }
      };

      await pc.setRemoteDescription({
        type: 'offer',
        sdp: callSignal.offerSdp,
      });
      callCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'call',
        user.uid,
        (candidate) => void pc.addIceCandidate(candidate).catch(() => {}),
      );

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await writeSignal(roomCode, 'call', {
        type: callSignal.type,
        status: 'accepted',
        fromUid: callSignal.fromUid,
        toUid: callSignal.toUid,
        offerSdp: callSignal.offerSdp,
        answerSdp: answer.sdp ?? null,
      });
      setActiveModal(callSignal.type === 'video_call' ? 'camera' : 'mic');
    } catch {
      cleanupCallMedia();
      setCallError('Permissão recusada no aparelho.');
    }
  };

  const handleRejectCall = async () => {
    if (!roomCode || !callSignal) return;
    await writeSignal(roomCode, 'call', {
      ...callSignal,
      status: 'rejected',
      answerSdp: null,
    });
    cleanupCallMedia();
  };

  const handleEndCall = async () => {
    if (roomCode && callSignal) {
      await writeSignal(roomCode, 'call', {
        ...callSignal,
        status: 'ended',
        answerSdp: null,
      });
    }
    cleanupCallMedia();
    setActiveModal((prev) => (prev === 'camera' ? null : prev));
  };

  const handleToggleMic = () => {
    if (!localCallStream) return;
    const next = !micMuted;
    localCallStream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  };

  const handleToggleCamera = () => {
    if (!localCallStream) return;
    const next = !cameraMuted;
    localCallStream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraMuted(next);
  };

  // Transmissão de tela
  const handleRequestScreen = async () => {
    if (!roomCode || !user || !peerUid) return;
    setScreenError(null);
    await clearCandidates(roomCode, 'screen');
    await writeSignal(roomCode, 'screen', {
      type: 'screen_share',
      status: 'ringing',
      fromUid: user.uid,
      toUid: peerUid,
      offerSdp: null,
      answerSdp: null,
    });
  };

  const handleStartLocalScreen = async () => {
    if (!roomCode || !user || !peerUid) return;
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError(
        'Este navegador Android não permite captura de tela pela web. No APK nativo (Capacitor + MediaProjection), ela funcionará normalmente.',
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      setLocalScreenStream(stream);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        void handleStopScreen();
      });

      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'screen', user.uid, event.candidate);
        }
      };
      screenCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'screen',
        user.uid,
        (candidate) => void pc.addIceCandidate(candidate).catch(() => {}),
      );

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await writeSignal(roomCode, 'screen', {
        type: 'screen_share',
        status: 'accepted',
        fromUid: user.uid,
        toUid: peerUid,
        offerSdp: offer.sdp ?? null,
        answerSdp: null,
      });
    } catch {
      cleanupScreenMedia();
      setScreenError('Transmissão cancelada ou não autorizada.');
    }
  };

  const handleRejectScreen = async () => {
    if (!roomCode || !screenSignal) return;
    await writeSignal(roomCode, 'screen', {
      ...screenSignal,
      status: 'rejected',
      offerSdp: null,
      answerSdp: null,
    });
    cleanupScreenMedia();
  };

  const handleStopScreen = async () => {
    if (roomCode && screenSignal) {
      await writeSignal(roomCode, 'screen', {
        ...screenSignal,
        status: 'ended',
        offerSdp: null,
        answerSdp: null,
      });
    }
    cleanupScreenMedia();
    setActiveModal((prev) => (prev === 'screen' ? null : prev));
  };

  // Comandos P2P diretos para lanterna e inversão de câmera no app E
  const sendDeviceControl = useCallback(
    (payload: { type: 'torch'; enabled: boolean } | { type: 'switch_camera' }) => {
      const channel =
        callDataChannelRef.current?.readyState === 'open'
          ? callDataChannelRef.current
          : null;
      if (channel) {
        channel.send(JSON.stringify(payload));
      }
    },
    [],
  );

  const handleToggleTorch = useCallback(() => {
    setTorchOn((prev) => {
      const next = !prev;
      sendDeviceControl({ type: 'torch', enabled: next });
      return next;
    });
  }, [sendDeviceControl]);

  const handleSwitchCamera = useCallback(() => {
    sendDeviceControl({ type: 'switch_camera' });
  }, [sendDeviceControl]);

  // Mensagem direta na tela
  const handleSendMessage = async (text: string) => {
    if (!roomCode || !user || !peerUid) return;
    await writeSignal(roomCode, 'message', {
      type: 'screen_message',
      status: 'ringing',
      fromUid: user.uid,
      toUid: peerUid,
      messageText: text,
      offerSdp: null,
      answerSdp: null,
    });
    setLastSentMessage(text);
  };

  const handleDismissMessage = async () => {
    if (!roomCode || !messageSignal) return;
    await writeSignal(roomCode, 'message', {
      ...messageSignal,
      status: 'ended',
      messageText: messageSignal.messageText ?? null,
    });
  };

  // Valores reais de bateria e Wi-Fi (nunca simulados)
  const batteryPercent =
    typeof telemetry?.batteryPercent === 'number'
      ? telemetry.batteryPercent
      : null;
  const batteryCharging = Boolean(telemetry?.batteryCharging);
  const wifiName = telemetry?.wifiName?.trim() || null;

  const isScreenActive =
    Boolean(localScreenStream) ||
    Boolean(remoteScreenStream) ||
    screenSignal?.status === 'accepted';
  const isCameraActive =
    Boolean(localCallStream?.getVideoTracks().some((t) => t.enabled)) ||
    (callSignal?.type === 'video_call' && callSignal.status === 'accepted');
  const isMicActive =
    Boolean(localCallStream?.getAudioTracks().some((t) => t.enabled)) ||
    callSignal?.status === 'accepted';

  const hasIncomingMessage =
    messageSignal?.status === 'ringing' &&
    Boolean(user) &&
    messageSignal.toUid === user?.uid &&
    Boolean(messageSignal.messageText);
  const hasIncomingScreen =
    screenSignal?.status === 'ringing' &&
    Boolean(user) &&
    screenSignal.toUid === user?.uid;
  const hasIncomingCall =
    callSignal?.status === 'ringing' &&
    Boolean(user) &&
    callSignal.toUid === user?.uid;

  return (
    <ErrorBoundary>
      <div
        className={`min-h-dvh bg-[#0A0C10] text-[#F2F4F8] flex flex-col px-5 ${
          notificationsOpen
            ? 'pt-6 pb-6'
            : 'items-center justify-center py-8'
        }`}
      >
        <div
          className={`w-full max-w-sm ${
            notificationsOpen
              ? 'mx-auto flex-1 flex flex-col gap-5 min-h-0'
              : 'space-y-6'
          }`}
        >
          {/* Topo compacto: marca H + bateria + Wi-Fi */}
          <header className="flex items-center justify-between gap-3 shrink-0">
            <div ref={menuRef} className="relative flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Abrir opções do aplicativo H"
                className="flex items-center gap-2.5 rounded-xl focus-visible:outline-2 focus-visible:outline-[#5C94FF] cursor-pointer group"
              >
                <span className="w-9 h-9 rounded-xl bg-[#141821] group-hover:bg-[#1A202C] border border-white/[0.1] group-hover:border-white/[0.18] flex items-center justify-center text-base font-bold text-[#F2F4F8] transition-colors">
                  H
                </span>
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  className="absolute top-full left-0 mt-2 w-56 rounded-xl bg-[#141821] border border-white/[0.12] p-1.5 shadow-xl z-40"
                >
                  {notifPermission === 'default' ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void handleRequestNotifPermission();
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-medium text-[#E2E6EF] hover:bg-white/[0.06] flex items-center gap-2.5 transition-colors cursor-pointer"
                    >
                      <Bell
                        className="w-4 h-4 text-[#5C94FF] shrink-0"
                        aria-hidden="true"
                      />
                      <span>Ativar notificações</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setPrivacyOpen(true);
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-medium text-[#E2E6EF] hover:bg-white/[0.06] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ShieldCheck
                      className="w-4 h-4 text-[#5C94FF] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Privacidade e permissões</span>
                  </button>
                </div>
              ) : null}
            </div>

            <div
              aria-label="Notificações, bateria e Wi-Fi do dispositivo conectado"
              className="flex items-center gap-2.5 text-xs text-[#C5CDDC] min-w-0"
            >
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
                    ? 'Fechar notificações do dispositivo E'
                    : notifications.length > 0
                      ? `Ver ${notifications.length} notificações do dispositivo E`
                      : 'Ver notificações do dispositivo E'
                }
                title="Notificações de E"
                className={`min-h-[36px] min-w-[36px] px-2 rounded-xl border inline-flex items-center justify-center gap-1 transition-colors shrink-0 cursor-pointer ${
                  notificationsOpen
                    ? 'bg-[#5C94FF]/15 border-[#5C94FF]/50 text-[#F2F4F8]'
                    : 'bg-[#141821] hover:bg-[#1A202C] border-white/[0.08] text-[#C5CDDC] hover:text-[#F2F4F8]'
                }`}
              >
                <Bell
                  className={`w-3.5 h-3.5 ${
                    notificationsOpen || notifications.length > 0
                      ? 'text-[#5C94FF]'
                      : 'text-[#A6B0C2]'
                  }`}
                  aria-hidden="true"
                />
                {notifications.length > 0 ? (
                  <span className="font-mono tabular-nums text-[11px] text-[#7AA8FF]">
                    {notifications.length}
                  </span>
                ) : null}
              </button>

              <span
                className="inline-flex items-center gap-1 font-mono tabular-nums whitespace-nowrap shrink-0"
                title={
                  batteryPercent !== null
                    ? `Bateria do aparelho conectado: ${batteryPercent}%`
                    : 'Bateria aguardando leitura do outro aparelho'
                }
              >
                {batteryCharging ? (
                  <BatteryCharging
                    className="w-4 h-4 text-[#5C94FF]"
                    aria-hidden="true"
                  />
                ) : (
                  <Battery
                    className="w-4 h-4 text-[#A6B0C2]"
                    aria-hidden="true"
                  />
                )}
                <span>{batteryPercent !== null ? `${batteryPercent}%` : '--%'}</span>
              </span>

              <span
                className="inline-flex items-center gap-1 min-w-0 max-w-[120px]"
                title={
                  wifiName
                    ? `Wi-Fi conectado: ${wifiName}`
                    : 'Nome do Wi-Fi aguardando aparelho E (Android nativo)'
                }
              >
                <Wifi
                  className={`w-4 h-4 shrink-0 ${
                    wifiName ? 'text-[#5C94FF]' : 'text-[#7C879C]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate text-[#9AA5B8]">
                  {wifiName ?? '—'}
                </span>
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
                  Mensagem de H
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
              aria-label="Notificações de E"
              className="flex-1 flex flex-col min-h-0 rounded-2xl bg-[#11141B] border border-white/[0.08] overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-white/[0.07] shrink-0 flex items-center">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  aria-label="Voltar"
                  title="Voltar"
                  className="min-h-[40px] min-w-[40px] rounded-xl text-[#C5CDDC] hover:text-[#F2F4F8] hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <NotificationsModalBody
                  isPaired={isPaired}
                  items={notifications}
                  onDelete={async (id) => {
                    if (!roomCode) return;
                    await deleteNotificationItem(roomCode, id);
                  }}
                />
              </div>
            </section>
          ) : (
            <>
              {/* Pedido recebido de transmissão de tela */}
          {hasIncomingScreen ? (
            <div className="rounded-2xl bg-[#141A26] border border-[#5C94FF]/45 p-4 space-y-3">
              <p className="text-sm font-medium text-[#F2F4F8]">
                O celular H pediu transmissão de tela.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleRejectScreen()}
                  className="min-h-[40px] rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] cursor-pointer"
                >
                  Recusar
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartLocalScreen()}
                  className="min-h-[40px] rounded-xl bg-[#5C94FF] text-[#070A10] text-xs font-semibold cursor-pointer"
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
                  onClick={() => void handleRejectCall()}
                  className="min-h-[40px] rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] cursor-pointer"
                >
                  Recusar
                </button>
                <button
                  type="button"
                  onClick={() => void handleAcceptCall()}
                  className="min-h-[40px] rounded-xl bg-[#5C94FF] text-[#070A10] text-xs font-semibold cursor-pointer"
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
              onClick={() => setActiveModal('screen')}
              className={`min-h-[126px] rounded-2xl border p-4 flex flex-col items-center justify-center gap-2.5 text-center transition-colors cursor-pointer ${
                isScreenActive
                  ? 'bg-[#5C94FF]/12 border-[#5C94FF]/50 text-[#F2F4F8]'
                  : 'bg-[#11141B] hover:bg-[#171B24] border-white/[0.08] text-[#E2E6EF]'
              }`}
            >
              <Monitor
                className={`w-6 h-6 ${
                  isScreenActive ? 'text-[#5C94FF]' : 'text-[#A6B0C2]'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-medium leading-snug">
                Transmissão de tela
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
                className={`w-6 h-6 ${
                  isCameraActive ? 'text-[#5C94FF]' : 'text-[#A6B0C2]'
                }`}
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
                className={`w-6 h-6 ${
                  isMicActive ? 'text-[#5C94FF]' : 'text-[#A6B0C2]'
                }`}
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
                className="w-6 h-6 text-[#A6B0C2]"
                aria-hidden="true"
              />
              <span className="text-xs font-medium leading-snug">
                Enviar mensagem
              </span>
            </button>
          </main>

          {/* Área de login Google → após login, o botão some e aparece o código de pareamento */}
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
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    {isPaired ? (
                      <p className="text-[11px] text-[#7C879C] mb-0.5">
                        {role === 'E' ? 'Conectado como E' : 'Conectado ao aparelho E'}
                      </p>
                    ) : null}
                    <p className="font-mono text-2xl font-medium tracking-[0.14em] text-[#F2F4F8]">
                      {roomCode ?? '—'}
                    </p>
                  </div>

                  {roomCode ? (
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      aria-label="Copiar código de pareamento"
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#C5CDDC] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#5C94FF]" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-white/[0.06] text-xs">
                  {isPaired ? (
                    <button
                      type="button"
                      onClick={() => void handleUnpair()}
                      className="inline-flex items-center gap-1.5 text-[#9AA5B8] hover:text-[#F2F4F8] cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Desvincular</span>
                    </button>
                  ) : (
                    <span className="text-[#7C879C]">
                      Aguardando o app E
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center gap-1.5 text-[#7C879C] hover:text-[#F2F4F8] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sair</span>
                  </button>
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

      {/* Modais simples sob demanda */}
      {activeModal === 'screen' && !screenStreamReady ? (
        <SimpleModal
          title="Transmissão de tela"
          onClose={() => setActiveModal(null)}
        >
          <ScreenModalBody
            isPaired={isPaired}
            role={role}
            myUid={user?.uid ?? null}
            screenSignal={screenSignal}
            remoteScreenStream={screenStreamReady ? remoteScreenStream : null}
            screenError={screenError}
            onRequestScreen={handleRequestScreen}
            onStartLocalScreen={handleStartLocalScreen}
            onStopScreen={handleStopScreen}
          />
        </SimpleModal>
      ) : null}

      {remoteScreenStream && screenStreamReady ? (
        <FullscreenScreenViewer
          stream={remoteScreenStream}
          label="Transmissão de tela em tela cheia"
          onExit={() => void handleStopScreen()}
        />
      ) : null}

      {(activeModal === 'camera' && !cameraStreamReady) ||
      activeModal === 'mic' ? (
        <SimpleModal
          title={activeModal === 'camera' ? 'Câmera' : 'Microfone'}
          onClose={() => setActiveModal(null)}
        >
          <MediaModalBody
            mode={activeModal}
            isPaired={isPaired}
            myUid={user?.uid ?? null}
            callSignal={callSignal}
            localStream={localCallStream}
            remoteStream={
              activeModal === 'camera'
                ? cameraStreamReady
                  ? remoteCallStream
                  : null
                : remoteCallStream
            }
            micMuted={micMuted}
            cameraMuted={cameraMuted}
            callError={callError}
            onStartCall={handleStartCall}
            onEndCall={handleEndCall}
            onToggleMic={handleToggleMic}
            onToggleCamera={handleToggleCamera}
          />
        </SimpleModal>
      ) : null}

      {remoteCallStream &&
      cameraStreamReady &&
      callSignal?.type === 'video_call' ? (
        <FullscreenScreenViewer
          stream={remoteCallStream}
          label="Câmera em tela cheia"
          showCameraControls
          torchOn={torchOn}
          onToggleTorch={handleToggleTorch}
          onSwitchCamera={handleSwitchCamera}
          onExit={() => void handleEndCall()}
        />
      ) : null}

      {activeModal === 'message' ? (
        <SimpleModal
          title="Enviar mensagem"
          onClose={() => setActiveModal(null)}
        >
          <MessageModalBody
            isPaired={isPaired}
            lastSentMessage={lastSentMessage}
            onSendMessage={handleSendMessage}
          />
        </SimpleModal>
      ) : null}

      {showNotifPrompt && notifPermission === 'default' ? (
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
                className="w-full min-h-[46px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
              >
                Ativar notificações
              </button>
              <button
                type="button"
                onClick={handleDismissNotifPrompt}
                className="w-full min-h-[40px] rounded-xl text-xs font-medium text-[#8D98AD] hover:text-[#E2E6EF] cursor-pointer"
              >
                Agora não
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <PrivacyDrawer
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
      />
      <OfflineBanner />
    </ErrorBoundary>
  );
}
