import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveDeviceLockReading } from '../lib/connectionState';
import { formatSafeFirebaseError } from '../lib/firebase';
import {
  IceCandidateQueue,
  MEDIA_REQUEST_TIMEOUT_MS,
  RECONNECT_RESPONSE_TIMEOUT_MS,
  SCREEN_ICE_DISCONNECT_GRACE_MS,
  addOrQueueIceCandidate,
  describeDeviceControlError,
  describeRtcState,
  flushIceCandidateQueue,
  hasTurnServerConfigured,
  parseDeviceControlAck,
  shouldAnswerIncomingScreenOffer,
  shouldApplyAnswerSdp,
  type DataChannelStatus,
  type DeviceControlPayload,
  type MediaCallDirection,
  type PeerConnPhase,
  type ScreenRecoveryState,
} from '../lib/rtcHelpers';
import {
  DEFAULT_RTC_CONFIGURATION,
  addIceCandidate,
  clearCandidates,
  subscribeRemoteCandidates,
  writeSignal,
  type SignalDoc,
} from '../services/webrtcService';

interface UseHeRtcSessionParams {
  roomCode: string | null;
  userUid: string | null;
  peerUid: string | null;
  callSignal: SignalDoc | null;
  screenSignal: SignalDoc | null;
  onCameraReady?: () => void;
  onScreenReady?: () => void;
  onCallAcceptedModal?: (type: 'audio_call' | 'video_call') => void;
  canRequestRemoteMedia?: boolean;
  remoteMediaBlockedReason?: string | null;
  onLiveLockState?: (reading: LiveDeviceLockReading | null) => void;
  onCallEndedModal?: () => void;
  onScreenEndedModal?: () => void;
}

const TORCH_ACK_TIMEOUT_MS = 4000;
const POST_ACCEPT_CONNECT_TIMEOUT_MS = 12_000;

export function useHeRtcSession({
  roomCode,
  userUid,
  peerUid,
  callSignal,
  screenSignal,
  onCameraReady,
  onScreenReady,
  onCallAcceptedModal,
  canRequestRemoteMedia = true,
  remoteMediaBlockedReason = null,
  onLiveLockState,
  onCallEndedModal,
  onScreenEndedModal,
}: UseHeRtcSessionParams) {
  const hasTurnServer = hasTurnServerConfigured(DEFAULT_RTC_CONFIGURATION);

  // Chamadas (câmera e microfone)
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(null);
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(null);
  const [cameraStreamReady, setCameraStreamReady] = useState(false);
  const [cameraViewOpen, setCameraViewOpen] = useState(false);
  const [cameraRecoveryState, setCameraRecoveryState] =
    useState<ScreenRecoveryState>('idle');
  const [liveLockState, setLiveLockState] = useState<LiveDeviceLockReading | null>(null);
  const [callConnPhase, setCallConnPhase] = useState<PeerConnPhase>('idle');
  const [callDataChannelState, setCallDataChannelState] =
    useState<DataChannelStatus>('closed');
  const [controlFeedback, setControlFeedback] = useState<string | null>(null);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [torchPending, setTorchPending] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraMuted, setCameraMuted] = useState(false);
  const [localFacingMode, setLocalFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingLocalCamera, setSwitchingLocalCamera] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  const callPcRef = useRef<RTCPeerConnection | null>(null);
  const callDataChannelRef = useRef<RTCDataChannel | null>(null);
  const callCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const callIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const callTimeoutRef = useRef<number | null>(null);
  const localCallStreamRef = useRef<MediaStream | null>(null);
  localCallStreamRef.current = localCallStream;
  const cameraMutedRef = useRef(false);
  cameraMutedRef.current = cameraMuted;
  const localFacingModeRef = useRef<'user' | 'environment'>('user');
  const switchingLocalCameraRef = useRef(false);

  const confirmedTorchOnRef = useRef(false);
  const controlFeedbackTimerRef = useRef<number | null>(null);
  const torchPendingTimerRef = useRef<number | null>(null);
  const cameraViewOpenRef = useRef(false);
  const cameraRecoveryStateRef = useRef<ScreenRecoveryState>('idle');
  const userEndedCallRef = useRef(false);
  const bgCallRetryPendingRef = useRef(false);
  const bgScreenRetryPendingRef = useRef(false);
  const bgCallRetryCountRef = useRef(0);
  const bgScreenRetryCountRef = useRef(0);
  const bgCallRetryTimerRef = useRef<number | null>(null);
  const bgScreenRetryTimerRef = useRef<number | null>(null);
  const retryCameraFnRef = useRef<(() => Promise<void>) | null>(null);
  const retryScreenFnRef = useRef<(() => Promise<void>) | null>(null);
  const lastCallDirectionRef = useRef<MediaCallDirection>('recvonly');
  const cameraExpiryTimerRef = useRef<number | null>(null);
  const cameraIceDisconnectTimerRef = useRef<number | null>(null);
  const cameraConnectGuardTimerRef = useRef<number | null>(null);
  const cameraReconnectingInFlightRef = useRef(false);
  const callSessionNonceRef = useRef(0);
  const suppressCallSignalEndedRef = useRef(false);
  const activeCameraRetryOfferSdpRef = useRef<string | null>(null);
  const canRequestRemoteMediaRef = useRef(canRequestRemoteMedia);
  const remoteMediaBlockedReasonRef = useRef(remoteMediaBlockedReason);
  const onLiveLockStateRef = useRef(onLiveLockState);
  canRequestRemoteMediaRef.current = canRequestRemoteMedia;
  remoteMediaBlockedReasonRef.current = remoteMediaBlockedReason;
  onLiveLockStateRef.current = onLiveLockState;

  // Transmissão de tela
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [screenStreamReady, setScreenStreamReady] = useState(false);
  const [screenViewOpen, setScreenViewOpen] = useState(false);
  const [screenRecoveryState, setScreenRecoveryState] =
    useState<ScreenRecoveryState>('idle');
  const [screenConnPhase, setScreenConnPhase] = useState<PeerConnPhase>('idle');
  const [screenError, setScreenError] = useState<string | null>(null);
  const [screenShareMicActive, setScreenShareMicActive] = useState(false);
  const [screenShareCameraActive, setScreenShareCameraActive] = useState(false);
  const [remoteControlAvailable, setRemoteControlAvailable] = useState<boolean | null>(null);
  const [remoteControlFeedback, setRemoteControlFeedback] = useState<string | null>(null);
  const screenShareMicActiveRef = useRef(false);
  const isScreenMicSessionRef = useRef(false);
  const screenShareCameraActiveRef = useRef(false);
  const isScreenCameraSessionRef = useRef(false);
  screenShareMicActiveRef.current = screenShareMicActive;
  screenShareCameraActiveRef.current = screenShareCameraActive;

  const screenPcRef = useRef<RTCPeerConnection | null>(null);
  const screenDataChannelRef = useRef<RTCDataChannel | null>(null);
  const remoteControlFeedbackTimerRef = useRef<number | null>(null);
  const screenCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const screenIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const screenTimeoutRef = useRef<number | null>(null);

  const screenViewOpenRef = useRef(false);
  const screenRecoveryStateRef = useRef<ScreenRecoveryState>('idle');
  const screenExpiryTimerRef = useRef<number | null>(null);
  const screenIceDisconnectTimerRef = useRef<number | null>(null);
  const screenConnectGuardTimerRef = useRef<number | null>(null);
  const screenReconnectingInFlightRef = useRef(false);
  const userStoppedScreenRef = useRef(false);
  const screenSessionNonceRef = useRef(0);
  const suppressScreenSignalEndedRef = useRef(false);

  const roomCodeRef = useRef(roomCode);
  const userUidRef = useRef(userUid);
  const peerUidRef = useRef(peerUid);
  const callSignalRef = useRef(callSignal);
  const screenSignalRef = useRef(screenSignal);
  roomCodeRef.current = roomCode;
  userUidRef.current = userUid;
  peerUidRef.current = peerUid;
  callSignalRef.current = callSignal;
  screenSignalRef.current = screenSignal;

  // Cronômetro real enquanto chamada estiver conectada
  useEffect(() => {
    if (callConnPhase !== 'connected') {
      setCallDurationSec(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setCallDurationSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callConnPhase]);

  const clearControlTimers = useCallback(() => {
    if (controlFeedbackTimerRef.current !== null) {
      window.clearTimeout(controlFeedbackTimerRef.current);
      controlFeedbackTimerRef.current = null;
    }
    if (torchPendingTimerRef.current !== null) {
      window.clearTimeout(torchPendingTimerRef.current);
      torchPendingTimerRef.current = null;
    }
  }, []);

  const showTimedControlFeedback = useCallback(
    (message: string | null, durationMs?: number) => {
      if (controlFeedbackTimerRef.current !== null) {
        window.clearTimeout(controlFeedbackTimerRef.current);
        controlFeedbackTimerRef.current = null;
      }
      setControlFeedback(message);
      if (message && durationMs && durationMs > 0) {
        controlFeedbackTimerRef.current = window.setTimeout(() => {
          setControlFeedback(null);
          controlFeedbackTimerRef.current = null;
        }, durationMs);
      }
    },
    [],
  );

  const clearCallTimeout = useCallback(() => {
    if (callTimeoutRef.current !== null) {
      window.clearTimeout(callTimeoutRef.current);
      callTimeoutRef.current = null;
    }
  }, []);

  const clearScreenTimeout = useCallback(() => {
    if (screenTimeoutRef.current !== null) {
      window.clearTimeout(screenTimeoutRef.current);
      screenTimeoutRef.current = null;
    }
  }, []);

  const clearCameraRecoveryTimers = useCallback(() => {
    if (cameraExpiryTimerRef.current !== null) {
      window.clearTimeout(cameraExpiryTimerRef.current);
      cameraExpiryTimerRef.current = null;
    }
    if (cameraIceDisconnectTimerRef.current !== null) {
      window.clearTimeout(cameraIceDisconnectTimerRef.current);
      cameraIceDisconnectTimerRef.current = null;
    }
    if (cameraConnectGuardTimerRef.current !== null) {
      window.clearTimeout(cameraConnectGuardTimerRef.current);
      cameraConnectGuardTimerRef.current = null;
    }
    cameraReconnectingInFlightRef.current = false;
    activeCameraRetryOfferSdpRef.current = null;
  }, []);

  const clearScreenRecoveryTimers = useCallback(() => {
    if (screenExpiryTimerRef.current !== null) {
      window.clearTimeout(screenExpiryTimerRef.current);
      screenExpiryTimerRef.current = null;
    }
    if (screenIceDisconnectTimerRef.current !== null) {
      window.clearTimeout(screenIceDisconnectTimerRef.current);
      screenIceDisconnectTimerRef.current = null;
    }
    if (screenConnectGuardTimerRef.current !== null) {
      window.clearTimeout(screenConnectGuardTimerRef.current);
      screenConnectGuardTimerRef.current = null;
    }
    screenReconnectingInFlightRef.current = false;
  }, []);

  const disposeCallPeerConnectionOnly = useCallback(() => {
    callSessionNonceRef.current += 1;
    clearCallTimeout();
    clearControlTimers();
    callCandidatesUnsubRef.current?.();
    callCandidatesUnsubRef.current = null;
    callIceQueueRef.current.clear();
    if (callDataChannelRef.current) {
      try {
        callDataChannelRef.current.onopen = null;
        callDataChannelRef.current.onclose = null;
        callDataChannelRef.current.onerror = null;
        callDataChannelRef.current.onmessage = null;
        callDataChannelRef.current.close();
      } catch {
        // ignore
      }
      callDataChannelRef.current = null;
    }
    setCallDataChannelState('closed');
    confirmedTorchOnRef.current = false;
    setTorchOn(false);
    setTorchPending(false);
    if (callPcRef.current) {
      callPcRef.current.onicecandidate = null;
      callPcRef.current.ontrack = null;
      callPcRef.current.onconnectionstatechange = null;
      callPcRef.current.oniceconnectionstatechange = null;
      callPcRef.current.ondatachannel = null;
      callPcRef.current.close();
      callPcRef.current = null;
    }
    setRemoteCallStream(null);
    setCameraStreamReady(false);
  }, [clearCallTimeout, clearControlTimers]);

  const markCameraRecoveryTimedOut = useCallback(
    (cancelPendingSignal = true) => {
      if (userEndedCallRef.current || !cameraViewOpenRef.current) return;
      clearCameraRecoveryTimers();
      disposeCallPeerConnectionOnly();
      cameraRecoveryStateRef.current = 'timed_out';
      setCameraRecoveryState('timed_out');
      setCallConnPhase('failed');

      if (!cancelPendingSignal) return;
      const activeRoom = roomCodeRef.current;
      const activeUid = userUidRef.current;
      const activePeer = peerUidRef.current;
      const activeSignal = callSignalRef.current;
      if (
        activeRoom &&
        activeUid &&
        activePeer &&
        activeSignal?.status === 'ringing' &&
        activeSignal.fromUid === activeUid
      ) {
        suppressCallSignalEndedRef.current = true;
        void writeSignal(activeRoom, 'call', {
          type: 'video_call',
          status: 'ended',
          fromUid: activeUid,
          toUid: activePeer,
          offerSdp: null,
          answerSdp: null,
        })
          .catch(() => {})
          .finally(() => {
            void clearCandidates(activeRoom, 'call').catch(() => {});
            window.setTimeout(() => {
              suppressCallSignalEndedRef.current = false;
            }, 220);
          });
      }
    },
    [clearCameraRecoveryTimers, disposeCallPeerConnectionOnly],
  );

  const confirmCameraFramesRecovered = useCallback(() => {
    clearCameraRecoveryTimers();
    cameraRecoveryStateRef.current = 'idle';
    setCameraRecoveryState('idle');
    setCallError(null);
    setCallConnPhase('connected');
  }, [clearCameraRecoveryTimers]);

  const getCameraInboundVideoStats = useCallback(async (): Promise<number> => {
    const pc = callPcRef.current;
    if (!pc || pc.connectionState === 'closed') return 0;
    try {
      const stats = await pc.getStats();
      let decoded = 0;
      stats.forEach((report) => {
        if (report.type === 'inbound-rtp') {
          const r = report as RTCInboundRtpStreamStats & { mediaType?: string };
          if ((r.kind === 'video' || r.mediaType === 'video') && typeof r.framesDecoded === 'number') {
            decoded = Math.max(decoded, r.framesDecoded);
          }
        }
      });
      return decoded;
    } catch {
      return 0;
    }
  }, []);

  const disposeScreenPeerConnectionOnly = useCallback(() => {
    screenSessionNonceRef.current += 1;
    clearScreenTimeout();
    screenCandidatesUnsubRef.current?.();
    screenCandidatesUnsubRef.current = null;
    screenIceQueueRef.current.clear();
    if (screenDataChannelRef.current) {
      screenDataChannelRef.current.onopen = null;
      screenDataChannelRef.current.onclose = null;
      screenDataChannelRef.current.onerror = null;
      screenDataChannelRef.current.onmessage = null;
      try {
        screenDataChannelRef.current.close();
      } catch {
        // ignore close error
      }
      screenDataChannelRef.current = null;
    }
    setRemoteControlAvailable(null);
    if (remoteControlFeedbackTimerRef.current !== null) {
      window.clearTimeout(remoteControlFeedbackTimerRef.current);
      remoteControlFeedbackTimerRef.current = null;
    }
    setRemoteControlFeedback(null);
    if (screenPcRef.current) {
      screenPcRef.current.onconnectionstatechange = null;
      screenPcRef.current.oniceconnectionstatechange = null;
      screenPcRef.current.onicecandidate = null;
      screenPcRef.current.ontrack = null;
      screenPcRef.current.close();
      screenPcRef.current = null;
    }
  }, [clearScreenTimeout]);

  const attachDataChannelHandlers = useCallback(
    (channel: RTCDataChannel) => {
      callDataChannelRef.current = channel;
      setCallDataChannelState(
        channel.readyState === 'open'
          ? 'open'
          : channel.readyState === 'connecting'
            ? 'connecting'
            : 'closed',
      );
      channel.onopen = () => {
        setCallDataChannelState('open');
        setTorchPending(false);
        if (torchPendingTimerRef.current !== null) {
          window.clearTimeout(torchPendingTimerRef.current);
          torchPendingTimerRef.current = null;
        }
        showTimedControlFeedback(null);
      };
      channel.onclose = () => {
        setCallDataChannelState('closed');
        setTorchPending(false);
        confirmedTorchOnRef.current = false;
        setTorchOn(false);
        setLiveLockState(null);
        onLiveLockStateRef.current?.(null);
        clearControlTimers();
      };
      channel.onerror = () => {
        setTorchPending(false);
        if (torchPendingTimerRef.current !== null) {
          window.clearTimeout(torchPendingTimerRef.current);
          torchPendingTimerRef.current = null;
        }
        setTorchOn(confirmedTorchOnRef.current);
        showTimedControlFeedback(null);
      };
      channel.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const ack = parseDeviceControlAck(event.data);
        if (!ack) return;

        if (ack.type === 'device_lock_state') {
          const receivedAtMs = Date.now();
          const reading: LiveDeviceLockReading = {
            locked: ack.locked,
            screenOn: ack.screenOn,
            updatedAtMs: ack.updatedAtMs ?? receivedAtMs,
            receivedAtMs,
          };
          setLiveLockState(reading);
          onLiveLockStateRef.current?.(reading);
          return;
        }

        const wasTorchPending = torchPendingTimerRef.current !== null;
        if (torchPendingTimerRef.current !== null) {
          window.clearTimeout(torchPendingTimerRef.current);
          torchPendingTimerRef.current = null;
        }
        setTorchPending(false);

        if (ack.type === 'torch_state') {
          confirmedTorchOnRef.current = ack.enabled;
          setTorchOn(ack.enabled);
          showTimedControlFeedback(null);
        } else if (ack.type === 'camera_facing') {
          if (ack.facing === 'front') {
            confirmedTorchOnRef.current = false;
            setTorchOn(false);
          }
          showTimedControlFeedback(
            ack.facing === 'front' ? 'Câmera frontal ativa' : 'Câmera traseira ativa',
            2200,
          );
        } else if (ack.type === 'control_error') {
          const normalized = ack.code.trim().toLowerCase();
          const isTorchError =
            wasTorchPending ||
            normalized === 'front_camera' ||
            normalized === 'front_camera_active' ||
            normalized === 'no_flash' ||
            normalized === 'flash_unavailable' ||
            normalized === 'torch_unavailable' ||
            normalized === 'os_blocked' ||
            normalized === 'torch_disabled_by_os' ||
            normalized === 'torch_policy_blocked' ||
            normalized === 'torch_failed' ||
            normalized === 'timeout';
          if (
            normalized === 'front_camera' ||
            normalized === 'front_camera_active' ||
            normalized === 'no_flash' ||
            normalized === 'flash_unavailable' ||
            normalized === 'torch_unavailable' ||
            normalized === 'os_blocked' ||
            normalized === 'torch_disabled_by_os' ||
            normalized === 'torch_policy_blocked'
          ) {
            confirmedTorchOnRef.current = false;
            setTorchOn(false);
          } else {
            setTorchOn(confirmedTorchOnRef.current);
          }
          // Não exibir aviso quando o flash falhar; o ícone laranja indica quando está ativo.
          if (isTorchError) {
            showTimedControlFeedback(null);
          } else {
            showTimedControlFeedback(describeDeviceControlError(ack.code), 4000);
          }
        }
      };
    },
    [clearControlTimers, showTimedControlFeedback],
  );

  const cleanupCallMedia = useCallback(() => {
    clearCameraRecoveryTimers();
    disposeCallPeerConnectionOnly();
    suppressCallSignalEndedRef.current = false;
    setLocalCallStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    cameraViewOpenRef.current = false;
    setCameraViewOpen(false);
    cameraRecoveryStateRef.current = 'idle';
    setCameraRecoveryState('idle');
    setCallConnPhase('idle');
    setControlFeedback(null);
    setLiveLockState(null);
    onLiveLockStateRef.current?.(null);
    setMicMuted(false);
    setCameraMuted(false);
    isScreenMicSessionRef.current = false;
    screenShareMicActiveRef.current = false;
    setScreenShareMicActive(false);
    isScreenCameraSessionRef.current = false;
    screenShareCameraActiveRef.current = false;
    setScreenShareCameraActive(false);
    localFacingModeRef.current = 'user';
    setLocalFacingMode('user');
    switchingLocalCameraRef.current = false;
    setSwitchingLocalCamera(false);
    bgCallRetryPendingRef.current = false;
    bgCallRetryCountRef.current = 0;
    if (bgCallRetryTimerRef.current !== null) {
      window.clearTimeout(bgCallRetryTimerRef.current);
      bgCallRetryTimerRef.current = null;
    }
  }, [clearCameraRecoveryTimers, disposeCallPeerConnectionOnly]);

  const cleanupScreenMedia = useCallback(() => {
    clearScreenRecoveryTimers();
    disposeScreenPeerConnectionOnly();
    suppressScreenSignalEndedRef.current = false;
    screenRecoveryStateRef.current = 'idle';
    setScreenRecoveryState('idle');
    screenViewOpenRef.current = false;
    setScreenViewOpen(false);
    setLocalScreenStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setRemoteScreenStream(null);
    setScreenStreamReady(false);
    setScreenConnPhase('idle');
    bgScreenRetryPendingRef.current = false;
    bgScreenRetryCountRef.current = 0;
    if (bgScreenRetryTimerRef.current !== null) {
      window.clearTimeout(bgScreenRetryTimerRef.current);
      bgScreenRetryTimerRef.current = null;
    }
  }, [clearScreenRecoveryTimers, disposeScreenPeerConnectionOnly]);

  const cleanupAllMedia = useCallback(() => {
    userEndedCallRef.current = true;
    userStoppedScreenRef.current = true;
    cleanupCallMedia();
    cleanupScreenMedia();
    setCallError(null);
    setScreenError(null);
  }, [cleanupCallMedia, cleanupScreenMedia]);

  useEffect(() => {
    return () => {
      cleanupCallMedia();
      cleanupScreenMedia();
    };
  }, [cleanupCallMedia, cleanupScreenMedia]);

  const markScreenRecoveryTimedOut = useCallback(
    (cancelPendingSignal = true) => {
      if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
      clearScreenRecoveryTimers();
      disposeScreenPeerConnectionOnly();
      screenRecoveryStateRef.current = 'timed_out';
      setScreenRecoveryState('timed_out');
      setScreenConnPhase('failed');

      if (!cancelPendingSignal) return;
      const activeRoom = roomCodeRef.current;
      const activeUid = userUidRef.current;
      const activePeer = peerUidRef.current;
      const activeSignal = screenSignalRef.current;
      if (
        activeRoom &&
        activeUid &&
        activePeer &&
        activeSignal?.status === 'ringing' &&
        activeSignal.fromUid === activeUid
      ) {
        suppressScreenSignalEndedRef.current = true;
        void writeSignal(activeRoom, 'screen', {
          type: 'screen_share',
          status: 'ended',
          fromUid: activeUid,
          toUid: activePeer,
          offerSdp: null,
          answerSdp: null,
        })
          .catch(() => {})
          .finally(() => {
            void clearCandidates(activeRoom, 'screen').catch(() => {});
            window.setTimeout(() => {
              suppressScreenSignalEndedRef.current = false;
            }, 220);
          });
      }
    },
    [clearScreenRecoveryTimers, disposeScreenPeerConnectionOnly],
  );

  const sendFreshScreenRequestSignal = useCallback(
    async (options?: { forceNewPairing?: boolean; sessionNonce?: number }) => {
      const activeRoom = roomCodeRef.current;
      const activeUid = userUidRef.current;
      const activePeer = peerUidRef.current;
      if (!activeRoom || !activeUid || !activePeer) return false;

      const forceNewPairing = Boolean(options?.forceNewPairing);
      const expectedNonce = options?.sessionNonce;
      const isCancelled = () =>
        userStoppedScreenRef.current ||
        (typeof expectedNonce === 'number' &&
          screenSessionNonceRef.current !== expectedNonce);

      const currentSignal = screenSignalRef.current;
      const shouldResetSignal =
        forceNewPairing &&
        currentSignal !== null &&
        currentSignal.status !== 'ended' &&
        currentSignal.status !== 'idle';

      if (shouldResetSignal) {
        suppressScreenSignalEndedRef.current = true;
        await writeSignal(activeRoom, 'screen', {
          type: 'screen_share',
          status: 'ended',
          fromUid: activeUid,
          toUid: activePeer,
          offerSdp: null,
          answerSdp: null,
        }).catch(() => {});
      }

      await clearCandidates(activeRoom, 'screen').catch(() => {});

      if (shouldResetSignal) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }

      suppressScreenSignalEndedRef.current = false;
      if (isCancelled()) {
        return false;
      }

      await writeSignal(activeRoom, 'screen', {
        type: 'screen_share',
        status: 'ringing',
        fromUid: activeUid,
        toUid: activePeer,
        offerSdp: null,
        answerSdp: null,
      });
      return !isCancelled();
    },
    [],
  );

  const scheduleBackgroundRetry = useCallback(
    (channel: 'call' | 'screen') => {
      if (channel === 'call') {
        if (userEndedCallRef.current || !cameraViewOpenRef.current) return;
        bgCallRetryPendingRef.current = true;
        if (bgCallRetryTimerRef.current !== null) return;
        bgCallRetryTimerRef.current = window.setTimeout(() => {
          bgCallRetryTimerRef.current = null;
          if (!userEndedCallRef.current && cameraViewOpenRef.current) {
            void retryCameraFnRef.current?.();
          }
        }, 2000);
        return;
      }

      if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
      bgScreenRetryPendingRef.current = true;
      if (bgScreenRetryTimerRef.current !== null) return;
      bgScreenRetryTimerRef.current = window.setTimeout(() => {
        bgScreenRetryTimerRef.current = null;
        if (!userStoppedScreenRef.current && screenViewOpenRef.current) {
          void retryScreenFnRef.current?.();
        }
      }, 2000);
    },
    [],
  );

  const handleAppLeftDuringScreenShare = useCallback(() => {
    // Ao sair do aplicativo durante a transmissão de tela, mantém a conexão ativa em PiP nativo sem cortar o WebRTC
  }, []);

  const handleAppReturnedDuringScreenShare = useCallback(() => {
    if (bgScreenRetryTimerRef.current !== null) {
      window.clearTimeout(bgScreenRetryTimerRef.current);
      bgScreenRetryTimerRef.current = null;
    }
    if (bgCallRetryTimerRef.current !== null) {
      window.clearTimeout(bgCallRetryTimerRef.current);
      bgCallRetryTimerRef.current = null;
    }
    if (
      bgScreenRetryPendingRef.current &&
      screenViewOpenRef.current &&
      !userStoppedScreenRef.current &&
      screenRecoveryStateRef.current === 'timed_out'
    ) {
      bgScreenRetryPendingRef.current = false;
      void retryScreenFnRef.current?.();
    }
    if (
      bgCallRetryPendingRef.current &&
      cameraViewOpenRef.current &&
      !userEndedCallRef.current &&
      cameraRecoveryStateRef.current === 'timed_out'
    ) {
      bgCallRetryPendingRef.current = false;
      void retryCameraFnRef.current?.();
    }
  }, []);

  const handleRemoteLockedDuringScreenShare = useCallback(() => {
    if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
    if (screenRecoveryStateRef.current === 'timed_out') return;
    markScreenRecoveryTimedOut();
  }, [markScreenRecoveryTimedOut]);

  const confirmScreenFramesRecovered = useCallback(() => {
    clearScreenRecoveryTimers();
    screenRecoveryStateRef.current = 'idle';
    setScreenRecoveryState('idle');
    setScreenError(null);
    setScreenConnPhase('connected');
  }, [clearScreenRecoveryTimers]);

  const getScreenInboundVideoStats = useCallback(async (): Promise<number> => {
    const pc = screenPcRef.current;
    if (!pc || pc.connectionState === 'closed') return 0;
    try {
      const stats = await pc.getStats();
      let decoded = 0;
      stats.forEach((report) => {
        if (
          report.type === 'inbound-rtp' &&
          (report as RTCInboundRtpStreamStats).kind === 'video'
        ) {
          const val = (report as RTCInboundRtpStreamStats).framesDecoded;
          if (typeof val === 'number' && val > decoded) {
            decoded = val;
          }
        }
      });
      return decoded;
    } catch {
      return 0;
    }
  }, []);

  const attachPeerStateMonitoring = useCallback(
    (
      pc: RTCPeerConnection,
      setPhase: (phase: PeerConnPhase) => void,
      onPhaseChange: (phase: PeerConnPhase) => void,
    ) => {
      const update = () => {
        const next = describeRtcState(pc.connectionState, pc.iceConnectionState);
        setPhase(next);
        onPhaseChange(next);
      };
      pc.onconnectionstatechange = update;
      pc.oniceconnectionstatechange = update;
    },
    [],
  );

  // Timeout inicial quando o usuário aguarda resposta no modal de chamada (antes do viewer abrir)
  useEffect(() => {
    clearCallTimeout();
    if (
      !roomCode ||
      !userUid ||
      !callSignal ||
      callSignal.status !== 'ringing' ||
      callSignal.fromUid !== userUid ||
      cameraViewOpen
    ) {
      return;
    }
    callTimeoutRef.current = window.setTimeout(() => {
      setCallError(
        'Sem resposta do outro aparelho. Confirme se ele está aberto, conectado e atualizado para aceitar chamadas.',
      );
      cleanupCallMedia();
      void writeSignal(roomCode, 'call', {
        ...callSignal,
        status: 'ended',
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }, MEDIA_REQUEST_TIMEOUT_MS);
    return clearCallTimeout;
  }, [callSignal, cameraViewOpen, clearCallTimeout, cleanupCallMedia, roomCode, userUid]);

  // Timeout inicial quando o usuário aguarda resposta no modal de transmissão (antes do viewer abrir)
  useEffect(() => {
    clearScreenTimeout();
    if (
      !roomCode ||
      !userUid ||
      !screenSignal ||
      screenSignal.status !== 'ringing' ||
      screenSignal.fromUid !== userUid ||
      screenViewOpen
    ) {
      return;
    }
    screenTimeoutRef.current = window.setTimeout(() => {
      setScreenError(
        'Sem resposta do outro aparelho. Confirme se ele está aberto e autorizado para compartilhar a tela.',
      );
      cleanupScreenMedia();
      void writeSignal(roomCode, 'screen', {
        ...screenSignal,
        status: 'ended',
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }, MEDIA_REQUEST_TIMEOUT_MS);
    return clearScreenTimeout;
  }, [
    clearScreenTimeout,
    cleanupScreenMedia,
    roomCode,
    screenSignal,
    screenViewOpen,
    userUid,
  ]);

  // Aplicar SDP answer em chamadas e tratar recusa/encerramento (fluxo unificado com câmera)
  useEffect(() => {
    if (!callSignal || !userUid) return;

    const pc = callPcRef.current;
    if (
      pc &&
      shouldApplyAnswerSdp({
        channel: 'call',
        signal: callSignal,
        myUid: userUid,
        hasRemoteDescription: Boolean(pc.currentRemoteDescription),
      }) &&
      callSignal.answerSdp
    ) {
      clearCallTimeout();
      if (cameraExpiryTimerRef.current !== null) {
        window.clearTimeout(cameraExpiryTimerRef.current);
        cameraExpiryTimerRef.current = null;
      }
      activeCameraRetryOfferSdpRef.current = null;
      if (cameraViewOpenRef.current && cameraRecoveryStateRef.current === 'reconnecting') {
        if (cameraConnectGuardTimerRef.current !== null) {
          window.clearTimeout(cameraConnectGuardTimerRef.current);
        }
        cameraConnectGuardTimerRef.current = window.setTimeout(() => {
          cameraConnectGuardTimerRef.current = null;
          if (!userEndedCallRef.current && cameraViewOpenRef.current) {
            setCallError('Não foi possível restabelecer o vídeo da câmera.');
            markCameraRecoveryTimedOut(false);
          }
        }, POST_ACCEPT_CONNECT_TIMEOUT_MS);
      }

      setCallConnPhase('connecting');
      void pc
        .setRemoteDescription({ type: 'answer', sdp: callSignal.answerSdp })
        .then(() => flushIceCandidateQueue(pc, callIceQueueRef.current))
        .catch((err) => {
          setCallError(
            formatSafeFirebaseError(err, 'Falha ao aplicar resposta WebRTC.'),
          );
          if (cameraViewOpenRef.current && !userEndedCallRef.current) {
            markCameraRecoveryTimedOut(false);
          } else {
            setCallConnPhase('failed');
          }
        });
    }

    if (callSignal.status === 'ended' || callSignal.status === 'rejected') {
      if (suppressCallSignalEndedRef.current) {
        return;
      }
      if (cameraViewOpenRef.current && !userEndedCallRef.current) {
        if (callSignal.status === 'rejected') {
          setCallError('Solicitação recusada pelo outro aparelho.');
        }
        markCameraRecoveryTimedOut(false);
      } else {
        const hadPendingOutgoing = Boolean(
          callPcRef.current &&
          callSignal.fromUid === userUid &&
          !userEndedCallRef.current
        );
        cleanupCallMedia();
        if (callSignal.status === 'rejected' && hadPendingOutgoing) {
          setCallError('Não foi possível iniciar a chamada no aparelho E.');
        }
      }
    }
  }, [callSignal, cleanupCallMedia, clearCallTimeout, markCameraRecoveryTimedOut, userUid]);

  // Tratar recusa/encerramento ou answerSdp na transmissão de tela
  useEffect(() => {
    if (!screenSignal || !userUid) return;

    const pc = screenPcRef.current;
    if (
      pc &&
      shouldApplyAnswerSdp({
        channel: 'screen',
        signal: screenSignal,
        myUid: userUid,
        hasRemoteDescription: Boolean(pc.currentRemoteDescription),
      }) &&
      screenSignal.answerSdp
    ) {
      clearScreenTimeout();
      setScreenConnPhase('connecting');
      void pc
        .setRemoteDescription({ type: 'answer', sdp: screenSignal.answerSdp })
        .then(() => flushIceCandidateQueue(pc, screenIceQueueRef.current))
        .catch((err) => {
          setScreenError(
            formatSafeFirebaseError(err, 'Falha ao aplicar resposta de tela.'),
          );
          if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
            markScreenRecoveryTimedOut(false);
          } else {
            setScreenConnPhase('failed');
          }
        });
    }

    if (screenSignal.status === 'ended' || screenSignal.status === 'rejected') {
      if (suppressScreenSignalEndedRef.current && screenSignal.status === 'ended') {
        return;
      }
      if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
        if (screenSignal.status === 'rejected') {
          setScreenError('Solicitação recusada pelo outro aparelho.');
        }
        markScreenRecoveryTimedOut(false);
      } else {
        cleanupScreenMedia();
      }
    }
  }, [
    cleanupScreenMedia,
    clearScreenTimeout,
    markScreenRecoveryTimedOut,
    screenSignal,
    userUid,
  ]);

  // Quando H recebe oferta de tela autorizada por E (fromUid: E, toUid: H, status: 'accepted')
  useEffect(() => {
    if (
      !roomCode ||
      !userUid ||
      userStoppedScreenRef.current ||
      !shouldAnswerIncomingScreenOffer({
        signal: screenSignal,
        myUid: userUid,
        hasPeerConnection: Boolean(screenPcRef.current),
      })
    ) {
      return;
    }

    const offerSdp = screenSignal!.offerSdp!;
    const signalFromUid = screenSignal!.fromUid;
    const signalToUid = screenSignal!.toUid;
    clearScreenTimeout();
    if (screenExpiryTimerRef.current !== null) {
      window.clearTimeout(screenExpiryTimerRef.current);
      screenExpiryTimerRef.current = null;
    }

    const sessionNonce = ++screenSessionNonceRef.current;

    if (screenViewOpenRef.current && screenRecoveryStateRef.current === 'reconnecting') {
      if (screenConnectGuardTimerRef.current !== null) {
        window.clearTimeout(screenConnectGuardTimerRef.current);
      }
      screenConnectGuardTimerRef.current = window.setTimeout(() => {
        screenConnectGuardTimerRef.current = null;
        if (
          screenSessionNonceRef.current === sessionNonce &&
          !userStoppedScreenRef.current &&
          screenViewOpenRef.current
        ) {
          setScreenError('Não foi possível restabelecer a transmissão de tela.');
          markScreenRecoveryTimedOut(false);
        }
      }, POST_ACCEPT_CONNECT_TIMEOUT_MS);
    }

    const connectReceiver = async () => {
      setScreenError(null);
      setScreenConnPhase('connecting');
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;
      screenIceQueueRef.current.clear();

      attachPeerStateMonitoring(pc, setScreenConnPhase, (phase) => {
        if (screenSessionNonceRef.current !== sessionNonce) return;
        if (!screenViewOpenRef.current || userStoppedScreenRef.current) {
          if (phase === 'failed') {
            setScreenError(
              'Não foi possível estabelecer conexão direta P2P para a tela.',
            );
          }
          return;
        }

        if (phase === 'connected') {
          bgScreenRetryPendingRef.current = false;
          bgScreenRetryCountRef.current = 0;
          if (bgScreenRetryTimerRef.current !== null) {
            window.clearTimeout(bgScreenRetryTimerRef.current);
            bgScreenRetryTimerRef.current = null;
          }
          if (screenIceDisconnectTimerRef.current !== null) {
            window.clearTimeout(screenIceDisconnectTimerRef.current);
            screenIceDisconnectTimerRef.current = null;
          }
        } else if (phase === 'reconnecting') {
          if (pc.connectionState !== 'closed') {
            try {
              pc.restartIce?.();
            } catch {
              // Tentativa best-effort de reinício ICE
            }
          }
          if (
            screenRecoveryStateRef.current === 'idle' &&
            screenIceDisconnectTimerRef.current === null
          ) {
            screenIceDisconnectTimerRef.current = window.setTimeout(() => {
              screenIceDisconnectTimerRef.current = null;
              if (
                screenSessionNonceRef.current === sessionNonce &&
                screenViewOpenRef.current &&
                !userStoppedScreenRef.current
              ) {
                markScreenRecoveryTimedOut();
                scheduleBackgroundRetry('screen');
              }
            }, SCREEN_ICE_DISCONNECT_GRACE_MS);
          }
        } else if (phase === 'failed' || phase === 'closed') {
          markScreenRecoveryTimedOut();
          scheduleBackgroundRetry('screen');
        }
      });

      pc.ondatachannel = (event) => {
        if (screenSessionNonceRef.current !== sessionNonce) return;
        const dc = event.channel;
        if (!dc || dc.label !== 'screen_controls') return;
        if (screenDataChannelRef.current && screenDataChannelRef.current !== dc) {
          try {
            screenDataChannelRef.current.close();
          } catch {
            // ignore
          }
        }
        screenDataChannelRef.current = dc;
        dc.onopen = () => {
          if (screenSessionNonceRef.current !== sessionNonce) return;
          try {
            dc.send(JSON.stringify({ type: 'remote_control_ping' }));
          } catch {
            // ignore
          }
        };
        dc.onclose = () => {
          if (screenSessionNonceRef.current !== sessionNonce) return;
          if (screenDataChannelRef.current === dc) {
            screenDataChannelRef.current = null;
            setRemoteControlAvailable(null);
          }
        };
        dc.onmessage = (msgEvent) => {
          if (screenSessionNonceRef.current !== sessionNonce) return;
          try {
            const payload = JSON.parse(String(msgEvent.data || '{}')) as {
              type?: string;
              enabled?: boolean;
              code?: string;
            };
            if (payload.type === 'remote_control_state') {
              setRemoteControlAvailable(Boolean(payload.enabled));
              if (payload.enabled) {
                setRemoteControlFeedback(null);
              }
            } else if (payload.type === 'remote_control_error') {
              if (payload.code === 'accessibility_disabled') {
                setRemoteControlAvailable(false);
                setRemoteControlFeedback('Ative "Controle remoto da tela" nas Configurações de Acessibilidade do E.');
              } else {
                setRemoteControlFeedback('Toque não aceito pela tela atual do E.');
              }
              if (remoteControlFeedbackTimerRef.current !== null) {
                window.clearTimeout(remoteControlFeedbackTimerRef.current);
              }
              remoteControlFeedbackTimerRef.current = window.setTimeout(() => {
                remoteControlFeedbackTimerRef.current = null;
                setRemoteControlFeedback(null);
              }, 3500);
            }
          } catch {
            // ignore malformed payload
          }
        };
      };

      const inbound = new MediaStream();
      pc.ontrack = (event) => {
        if (screenSessionNonceRef.current !== sessionNonce) return;
        const tracks = event.streams[0]?.getTracks() ?? [event.track];
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
          }
          track.onended = () => {
            if (screenSessionNonceRef.current !== sessionNonce) return;
            if (!userStoppedScreenRef.current && screenViewOpenRef.current) {
              markScreenRecoveryTimedOut();
            } else {
              setScreenError('O outro aparelho encerrou a transmissão de tela.');
              cleanupScreenMedia();
            }
          };
        });
        if (inbound.getVideoTracks().length > 0) {
          setRemoteScreenStream(inbound);
          setScreenStreamReady(true);
          screenViewOpenRef.current = true;
          setScreenViewOpen(true);
          onScreenReady?.();
        }
      };

      pc.onicecandidate = (event) => {
        if (screenSessionNonceRef.current !== sessionNonce) return;
        if (event.candidate) {
          void addIceCandidate(roomCode, 'screen', userUid, event.candidate).catch(
            () => {},
          );
        }
      };

      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      if (screenSessionNonceRef.current !== sessionNonce) return;

      screenCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'screen',
        userUid,
        (candidate) => {
          void addOrQueueIceCandidate(pc, screenIceQueueRef.current, candidate);
        },
        (err) => {
          setScreenError(
            formatSafeFirebaseError(err, 'Erro ao ler ICE candidates de tela.'),
          );
        },
      );
      await flushIceCandidateQueue(pc, screenIceQueueRef.current);
      if (screenSessionNonceRef.current !== sessionNonce) return;

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (screenSessionNonceRef.current !== sessionNonce) return;

      await writeSignal(roomCode, 'screen', {
        type: 'screen_share',
        status: 'accepted',
        fromUid: signalFromUid,
        toUid: signalToUid,
        offerSdp,
        answerSdp: answer.sdp ?? null,
      });
    };

    void connectReceiver().catch((err) => {
      if (screenSessionNonceRef.current !== sessionNonce) return;
      if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
        markScreenRecoveryTimedOut();
      } else {
        cleanupScreenMedia();
        setScreenError(
          formatSafeFirebaseError(
            err,
            'Não foi possível conectar à transmissão de tela.',
          ),
        );
      }
    });
  }, [
    attachPeerStateMonitoring,
    cleanupScreenMedia,
    clearScreenTimeout,
    markScreenRecoveryTimedOut,
    onScreenReady,
    roomCode,
    screenSignal,
    userUid,
  ]);

  // Iniciar chamada (áudio ou vídeo) no modo recvonly (só receber de E) ou sendrecv (duas vias)
  const handleStartCall = useCallback(
    async (
      type: 'audio_call' | 'video_call',
      direction: MediaCallDirection = 'recvonly',
      isScreenMicCall = false,
      isScreenCameraCall = false,
    ) => {
      if (!roomCode || !userUid || !peerUid) return;
      userEndedCallRef.current = false;
      lastCallDirectionRef.current = direction;
      setCallError(null);
      showTimedControlFeedback(null);
      cleanupCallMedia();
      isScreenMicSessionRef.current = isScreenMicCall;
      screenShareMicActiveRef.current = isScreenMicCall;
      setScreenShareMicActive(isScreenMicCall);
      isScreenCameraSessionRef.current = isScreenCameraCall;
      screenShareCameraActiveRef.current = isScreenCameraCall;
      setScreenShareCameraActive(isScreenCameraCall);
      const sessionNonce = ++callSessionNonceRef.current;

      try {
        let localStream: MediaStream | null = null;
        const startsMuted = !(
          direction === 'sendrecv' &&
          (type === 'audio_call' || isScreenCameraCall)
        );
        setMicMuted(startsMuted);

        if (direction === 'sendrecv') {
          if (!navigator.mediaDevices?.getUserMedia) {
            setCallError(
              'Este dispositivo não suporta captura local de câmera/microfone. Use o modo só receber.',
            );
            return;
          }
          localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: type === 'video_call' && !isScreenCameraCall,
          });
          if (callSessionNonceRef.current !== sessionNonce || userEndedCallRef.current) {
            localStream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStream.getAudioTracks().forEach((t) => {
            t.enabled = !startsMuted;
          });
          const startFacing = localStream.getVideoTracks()[0]?.getSettings?.().facingMode;
          const resolvedStartFacing = startFacing === 'environment' ? 'environment' : 'user';
          localFacingModeRef.current = resolvedStartFacing;
          setLocalFacingMode(resolvedStartFacing);
          setLocalCallStream(localStream);
        } else if (type === 'video_call' && direction === 'recvonly' && !isScreenCameraCall) {
          // No modo "Iniciar" da câmera, adquire o microfone preemptivamente mutado para uso imediato no botão da barra
          if (navigator.mediaDevices?.getUserMedia) {
            try {
              localStream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: false,
              });
              if (callSessionNonceRef.current !== sessionNonce || userEndedCallRef.current) {
                localStream.getTracks().forEach((t) => t.stop());
                return;
              }
              localStream.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
              setLocalCallStream(localStream);
            } catch {
              // Permissão negada ou indisponível: mantém visualização sem falhar
            }
          }
        }

        await clearCandidates(roomCode, 'call').catch(() => {});
        if (callSessionNonceRef.current !== sessionNonce || userEndedCallRef.current) {
          return;
        }

        const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
        callPcRef.current = pc;
        callIceQueueRef.current.clear();
        setCallConnPhase('connecting');

        attachPeerStateMonitoring(pc, setCallConnPhase, (phase) => {
          if (callSessionNonceRef.current !== sessionNonce) return;
          if (!cameraViewOpenRef.current || userEndedCallRef.current) {
            if (phase === 'failed') {
              setCallError(
                'Não foi possível conectar o áudio/vídeo diretamente entre os aparelhos.',
              );
            }
            return;
          }
          if (phase === 'connected') {
            bgCallRetryPendingRef.current = false;
            bgCallRetryCountRef.current = 0;
            if (bgCallRetryTimerRef.current !== null) {
              window.clearTimeout(bgCallRetryTimerRef.current);
              bgCallRetryTimerRef.current = null;
            }
            if (cameraIceDisconnectTimerRef.current !== null) {
              window.clearTimeout(cameraIceDisconnectTimerRef.current);
              cameraIceDisconnectTimerRef.current = null;
            }
          } else if (phase === 'reconnecting') {
            if (pc.connectionState !== 'closed') {
              try {
                pc.restartIce?.();
              } catch {
                // Tentativa best-effort de reinício ICE
              }
            }
            if (
              cameraRecoveryStateRef.current === 'idle' &&
              cameraIceDisconnectTimerRef.current === null
            ) {
              cameraIceDisconnectTimerRef.current = window.setTimeout(() => {
                cameraIceDisconnectTimerRef.current = null;
                if (
                  callSessionNonceRef.current === sessionNonce &&
                  cameraViewOpenRef.current &&
                  !userEndedCallRef.current
                ) {
                  markCameraRecoveryTimedOut();
                  scheduleBackgroundRetry('call');
                }
              }, RECONNECT_RESPONSE_TIMEOUT_MS);
            }
          } else if (phase === 'failed' || phase === 'closed') {
            markCameraRecoveryTimedOut();
            scheduleBackgroundRetry('call');
          }
        });

        const dc = pc.createDataChannel('controls');
        attachDataChannelHandlers(dc);

        if (localStream) {
          localStream.getTracks().forEach((track) => pc.addTrack(track, localStream!));
          if (type === 'video_call' && localStream.getVideoTracks().length === 0) {
            pc.addTransceiver('video', { direction: 'recvonly' });
          }
        } else {
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (type === 'video_call') {
            pc.addTransceiver('video', { direction: 'recvonly' });
          }
        }

        const inbound = new MediaStream();
        setRemoteCallStream(inbound);
        pc.ontrack = (event) => {
          if (callSessionNonceRef.current !== sessionNonce) return;
          const tracks = event.streams[0]?.getTracks() ?? [event.track];
          let addedNewTrack = false;
          tracks.forEach((track) => {
            if (
              isScreenMicSessionRef.current &&
              !isScreenCameraSessionRef.current &&
              track.kind === 'audio'
            ) {
              track.enabled = false;
            }
            if (isScreenCameraSessionRef.current && track.kind === 'audio') {
              track.enabled = true;
            }
            if (track.kind === 'video') {
              track.enabled = true;
            }
            if (!inbound.getTrackById(track.id)) {
              inbound.addTrack(track);
              addedNewTrack = true;
            }
          });
          if (isScreenMicSessionRef.current && !isScreenCameraSessionRef.current) {
            inbound.getAudioTracks().forEach((track) => {
              track.enabled = false;
            });
          } else if (isScreenCameraSessionRef.current) {
            inbound.getAudioTracks().forEach((track) => {
              track.enabled = true;
            });
          }
          if (addedNewTrack) {
            setRemoteCallStream(new MediaStream(inbound.getTracks()));
          }
          if (type === 'video_call' && inbound.getVideoTracks().length > 0) {
            setCameraStreamReady(true);
            if (!isScreenCameraSessionRef.current) {
              cameraViewOpenRef.current = true;
              setCameraViewOpen(true);
              cameraRecoveryStateRef.current = 'idle';
              setCameraRecoveryState('idle');
              onCameraReady?.();
              inbound.getVideoTracks().forEach((vt) => {
                vt.onended = () => {
                  if (callSessionNonceRef.current !== sessionNonce) return;
                  if (cameraViewOpenRef.current && !userEndedCallRef.current) {
                    markCameraRecoveryTimedOut();
                  }
                };
              });
            } else {
              inbound.getVideoTracks().forEach((vt) => {
                vt.onended = () => {
                  if (callSessionNonceRef.current !== sessionNonce) return;
                  setCameraStreamReady(false);
                };
              });
            }
          }
        };

        pc.onicecandidate = (event) => {
          if (callSessionNonceRef.current !== sessionNonce) return;
          if (event.candidate) {
            void addIceCandidate(roomCode, 'call', userUid, event.candidate).catch(
              () => {},
            );
          }
        };

        callCandidatesUnsubRef.current = subscribeRemoteCandidates(
          roomCode,
          'call',
          userUid,
          (candidate) => {
            void addOrQueueIceCandidate(pc, callIceQueueRef.current, candidate);
          },
          (err) => {
            setCallError(
              formatSafeFirebaseError(err, 'Erro ao ler ICE candidates de chamada.'),
            );
          },
        );

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (callSessionNonceRef.current !== sessionNonce || userEndedCallRef.current) {
          return;
        }
        await writeSignal(roomCode, 'call', {
          type,
          status: 'ringing',
          fromUid: userUid,
          toUid: peerUid,
          offerSdp: offer.sdp ?? null,
          answerSdp: null,
        });
      } catch (err) {
        cleanupCallMedia();
        setCallError(
          formatSafeFirebaseError(
            err,
            'Permissão negada ou falha ao iniciar chamada.',
          ),
        );
      }
    },
    [
      attachDataChannelHandlers,
      attachPeerStateMonitoring,
      cleanupCallMedia,
      markCameraRecoveryTimedOut,
      onCameraReady,
      peerUid,
      roomCode,
      showTimedControlFeedback,
      userUid,
    ],
  );

  const handleAcceptCall = useCallback(async () => {
    if (!roomCode || !userUid || !callSignal?.offerSdp) return;
    setCallError(null);
    cleanupCallMedia();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callSignal.type === 'video_call',
      });
      const acceptFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
      const resolvedAcceptFacing = acceptFacing === 'environment' ? 'environment' : 'user';
      localFacingModeRef.current = resolvedAcceptFacing;
      setLocalFacingMode(resolvedAcceptFacing);
      setLocalCallStream(stream);
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      callPcRef.current = pc;
      callIceQueueRef.current.clear();
      setCallConnPhase('connecting');

      attachPeerStateMonitoring(pc, setCallConnPhase, (phase) => {
        if (phase === 'failed') {
          setCallError('Falha na conexão P2P durante a chamada.');
        }
      });

      pc.ondatachannel = (event) => {
        if (event.channel.label === 'controls') {
          attachDataChannelHandlers(event.channel);
        }
      };

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const inbound = new MediaStream();
      setRemoteCallStream(inbound);
      pc.ontrack = (event) => {
        const tracks = event.streams[0]?.getTracks() ?? [event.track];
        let addedNewTrack = false;
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
            addedNewTrack = true;
          }
        });
        if (addedNewTrack) {
          setRemoteCallStream(new MediaStream(inbound.getTracks()));
        }
        if (
          callSignal.type === 'video_call' &&
          inbound.getVideoTracks().length > 0
        ) {
          setCameraStreamReady(true);
          onCameraReady?.();
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'call', userUid, event.candidate).catch(
            () => {},
          );
        }
      };

      await pc.setRemoteDescription({
        type: 'offer',
        sdp: callSignal.offerSdp,
      });
      callCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'call',
        userUid,
        (candidate) => {
          void addOrQueueIceCandidate(pc, callIceQueueRef.current, candidate);
        },
      );
      await flushIceCandidateQueue(pc, callIceQueueRef.current);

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
      onCallAcceptedModal?.(
        callSignal.type === 'video_call' ? 'video_call' : 'audio_call',
      );
    } catch (err) {
      cleanupCallMedia();
      setCallError(
        formatSafeFirebaseError(err, 'Permissão recusada no aparelho.'),
      );
    }
  }, [
    attachDataChannelHandlers,
    attachPeerStateMonitoring,
    callSignal,
    cleanupCallMedia,
    onCallAcceptedModal,
    onCameraReady,
    roomCode,
    userUid,
  ]);

  const handleRejectCall = useCallback(async () => {
    if (!roomCode || !callSignal) return;
    await writeSignal(roomCode, 'call', {
      ...callSignal,
      status: 'rejected',
      answerSdp: null,
    }).catch(() => {});
    cleanupCallMedia();
  }, [callSignal, cleanupCallMedia, roomCode]);

  const retryCameraConnection = useCallback(async () => {
    if (!roomCode || !userUid || !peerUid) return;
    if (
      cameraReconnectingInFlightRef.current ||
      cameraRecoveryStateRef.current === 'reconnecting'
    ) {
      return;
    }
    if (!canRequestRemoteMediaRef.current) {
      setCallError(
        remoteMediaBlockedReasonRef.current ||
          'Outro aparelho bloqueado ou sem confirmação recente de desbloqueio.',
      );
      markCameraRecoveryTimedOut(false);
      return;
    }

    userEndedCallRef.current = false;
    clearCameraRecoveryTimers();
    disposeCallPeerConnectionOnly();
    const sessionNonce = ++callSessionNonceRef.current;

    cameraViewOpenRef.current = true;
    setCameraViewOpen(true);
    cameraRecoveryStateRef.current = 'reconnecting';
    setCameraRecoveryState('reconnecting');
    cameraReconnectingInFlightRef.current = true;
    setCallError(null);
    setCallConnPhase('connecting');

    try {
      const currentSignal = callSignalRef.current;
      const shouldResetSignal =
        currentSignal !== null &&
        currentSignal.status !== 'ended' &&
        currentSignal.status !== 'idle' &&
        currentSignal.status !== 'rejected';

      if (shouldResetSignal) {
        suppressCallSignalEndedRef.current = true;
        await writeSignal(roomCode, 'call', {
          type: 'video_call',
          status: 'ended',
          fromUid: userUid,
          toUid: peerUid,
          offerSdp: null,
          answerSdp: null,
        }).catch(() => {});
      }

      await clearCandidates(roomCode, 'call').catch(() => {});

      if (shouldResetSignal) {
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }

      if (
        callSessionNonceRef.current !== sessionNonce ||
        userEndedCallRef.current ||
        !cameraViewOpenRef.current
      ) {
        suppressCallSignalEndedRef.current = false;
        return;
      }

      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      callPcRef.current = pc;
      callIceQueueRef.current.clear();

      attachPeerStateMonitoring(pc, setCallConnPhase, (phase) => {
        if (callSessionNonceRef.current !== sessionNonce) return;
        if (!cameraViewOpenRef.current || userEndedCallRef.current) return;
        if (phase === 'connected') {
          if (cameraIceDisconnectTimerRef.current !== null) {
            window.clearTimeout(cameraIceDisconnectTimerRef.current);
            cameraIceDisconnectTimerRef.current = null;
          }
        } else if (phase === 'reconnecting') {
          if (
            cameraRecoveryStateRef.current === 'idle' &&
            cameraIceDisconnectTimerRef.current === null
          ) {
            cameraIceDisconnectTimerRef.current = window.setTimeout(() => {
              cameraIceDisconnectTimerRef.current = null;
              if (
                callSessionNonceRef.current === sessionNonce &&
                cameraViewOpenRef.current &&
                !userEndedCallRef.current
              ) {
                markCameraRecoveryTimedOut();
              }
            }, RECONNECT_RESPONSE_TIMEOUT_MS);
          }
        } else if (phase === 'failed' || phase === 'closed') {
          markCameraRecoveryTimedOut();
          scheduleBackgroundRetry('call');
        }
      });

      const dc = pc.createDataChannel('controls');
      attachDataChannelHandlers(dc);

      const direction = lastCallDirectionRef.current;
      if (direction === 'sendrecv' && navigator.mediaDevices?.getUserMedia) {
        const existingLocal = localCallStreamRef.current;
        const hasLiveLocal =
          existingLocal !== null &&
          existingLocal.getVideoTracks().some((t) => t.readyState === 'live') &&
          existingLocal.getAudioTracks().some((t) => t.readyState === 'live');
        const localStream = hasLiveLocal
          ? existingLocal
          : await navigator.mediaDevices.getUserMedia({ audio: true, video: true });

        if (
          callSessionNonceRef.current !== sessionNonce ||
          userEndedCallRef.current ||
          !cameraViewOpenRef.current
        ) {
          if (!hasLiveLocal) {
            localStream.getTracks().forEach((t) => t.stop());
          }
          suppressCallSignalEndedRef.current = false;
          return;
        }
        if (!hasLiveLocal) {
          setLocalCallStream(localStream);
        }
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
      } else {
        const existingLocal = localCallStreamRef.current;
        const liveAudioTracks =
          existingLocal?.getAudioTracks().filter((t) => t.readyState === 'live') ?? [];
        if (existingLocal && liveAudioTracks.length > 0) {
          liveAudioTracks.forEach((track) => pc.addTrack(track, existingLocal));
        } else {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        }
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      const inbound = new MediaStream();
      setRemoteCallStream(inbound);
      pc.ontrack = (event) => {
        if (callSessionNonceRef.current !== sessionNonce) return;
        const tracks = event.streams[0]?.getTracks() ?? [event.track];
        let addedNewTrack = false;
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
            addedNewTrack = true;
          }
        });
        if (addedNewTrack) {
          setRemoteCallStream(new MediaStream(inbound.getTracks()));
        }
        if (inbound.getVideoTracks().length > 0) {
          setCameraStreamReady(true);
          inbound.getVideoTracks().forEach((vt) => {
            vt.onended = () => {
              if (callSessionNonceRef.current !== sessionNonce) return;
              if (cameraViewOpenRef.current && !userEndedCallRef.current) {
                markCameraRecoveryTimedOut();
              }
            };
          });
        }
      };

      pc.onicecandidate = (event) => {
        if (callSessionNonceRef.current !== sessionNonce) return;
        if (event.candidate) {
          void addIceCandidate(roomCode, 'call', userUid, event.candidate).catch(() => {});
        }
      };

      callCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'call',
        userUid,
        (candidate) => {
          void addOrQueueIceCandidate(pc, callIceQueueRef.current, candidate);
        },
        () => {},
      );

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (
        callSessionNonceRef.current !== sessionNonce ||
        userEndedCallRef.current ||
        !cameraViewOpenRef.current
      ) {
        suppressCallSignalEndedRef.current = false;
        return;
      }

      const offerSdp = offer.sdp ?? null;
      activeCameraRetryOfferSdpRef.current = offerSdp;

      await writeSignal(roomCode, 'call', {
        type: 'video_call',
        status: 'ringing',
        fromUid: userUid,
        toUid: peerUid,
        offerSdp,
        answerSdp: null,
      });

      if (shouldResetSignal) {
        window.setTimeout(() => {
          suppressCallSignalEndedRef.current = false;
        }, 220);
      }

      if (
        callSessionNonceRef.current !== sessionNonce ||
        userEndedCallRef.current ||
        !cameraViewOpenRef.current
      ) {
        return;
      }

      cameraExpiryTimerRef.current = window.setTimeout(() => {
        cameraExpiryTimerRef.current = null;
        if (
          callSessionNonceRef.current !== sessionNonce ||
          userEndedCallRef.current ||
          !cameraViewOpenRef.current
        ) {
          return;
        }
        const latestSignal = callSignalRef.current;
        const acceptedCurrentOffer =
          latestSignal?.status === 'accepted' &&
          latestSignal.offerSdp === activeCameraRetryOfferSdpRef.current;
        if (!acceptedCurrentOffer) {
          setCallError('Sem resposta do outro aparelho.');
          markCameraRecoveryTimedOut(true);
        }
      }, RECONNECT_RESPONSE_TIMEOUT_MS);
    } catch (err) {
      suppressCallSignalEndedRef.current = false;
      setCallError(
        formatSafeFirebaseError(err, 'Não foi possível reconectar à câmera.'),
      );
      markCameraRecoveryTimedOut();
    } finally {
      cameraReconnectingInFlightRef.current = false;
    }
  }, [
    attachDataChannelHandlers,
    attachPeerStateMonitoring,
    clearCameraRecoveryTimers,
    disposeCallPeerConnectionOnly,
    markCameraRecoveryTimedOut,
    peerUid,
    roomCode,
    userUid,
  ]);

  const handleEndCall = useCallback(async () => {
    userEndedCallRef.current = true;
    callSessionNonceRef.current += 1;
    suppressCallSignalEndedRef.current = false;
    clearCameraRecoveryTimers();
    const activeRoom = roomCodeRef.current;
    const activeUid = userUidRef.current;
    const activePeer = peerUidRef.current;
    const activeSignal = callSignalRef.current;
    const fromUid = activeSignal?.fromUid || activeUid;
    const toUid = activeSignal?.toUid || activePeer;
    if (activeRoom && fromUid && toUid && fromUid !== toUid) {
      await writeSignal(activeRoom, 'call', {
        type: activeSignal?.type === 'audio_call' ? 'audio_call' : 'video_call',
        status: 'ended',
        fromUid,
        toUid,
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }
    if (activeRoom) {
      void clearCandidates(activeRoom, 'call').catch(() => {});
    }
    cleanupCallMedia();
    onCallEndedModal?.();
  }, [cleanupCallMedia, clearCameraRecoveryTimers, onCallEndedModal]);

  const handleToggleMic = useCallback(async () => {
    const next = !micMuted;
    setMicMuted(next);

    let stream = localCallStreamRef.current;
    if (!next) {
      // Ativando microfone: se ainda não houver faixa de áudio ativa, adquire
      const hasLiveAudio =
        stream?.getAudioTracks().some((t) => t.readyState === 'live') ?? false;
      if (!stream || !hasLiveAudio) {
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            const audioStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            const activeIsCall =
              cameraViewOpenRef.current || Boolean(callPcRef.current);
            const activeIsScreen =
              screenViewOpenRef.current || Boolean(screenPcRef.current);
            if (
              (activeIsCall && userEndedCallRef.current) ||
              (!activeIsCall && (!activeIsScreen || userStoppedScreenRef.current))
            ) {
              audioStream.getTracks().forEach((t) => t.stop());
              return;
            }
            audioStream.getAudioTracks().forEach((t) => {
              t.enabled = true;
            });
            if (stream) {
              const combined = new MediaStream([
                ...stream.getVideoTracks(),
                ...audioStream.getAudioTracks(),
              ]);
              localCallStreamRef.current = combined;
              setLocalCallStream(combined);
              stream = combined;
            } else {
              localCallStreamRef.current = audioStream;
              setLocalCallStream(audioStream);
              stream = audioStream;
            }
            const pc = callPcRef.current || screenPcRef.current;
            if (pc && pc.connectionState !== 'closed') {
              const existingAudioSender = pc
                .getSenders()
                .find((s) => s.track?.kind === 'audio');
              const newAudioTrack = audioStream.getAudioTracks()[0];
              if (newAudioTrack) {
                if (existingAudioSender) {
                  await existingAudioSender.replaceTrack(newAudioTrack);
                } else {
                  pc.addTrack(newAudioTrack, stream);
                }
              }
            }
          } catch {
            // Permissão negada ou indisponível: mantém estado mutado honesto
            setMicMuted(true);
          }
        } else {
          setMicMuted(true);
        }
      } else {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
      }
    } else {
      // Silenciando microfone
      if (stream) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
    }
  }, [micMuted]);

  const handleToggleCamera = useCallback(() => {
    if (!localCallStream) return;
    const next = !cameraMuted;
    localCallStream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraMuted(next);
  }, [cameraMuted, localCallStream]);

  // Transmissão de tela
  const handleRequestScreen = useCallback(async () => {
    if (!roomCode || !userUid || !peerUid) return;
    if (!canRequestRemoteMediaRef.current) {
      setScreenError(
        remoteMediaBlockedReasonRef.current ||
          'Aguardando confirmação recente de que o outro aparelho está desbloqueado.',
      );
      return;
    }
    userStoppedScreenRef.current = false;
    setScreenError(null);
    cleanupScreenMedia();
    setMicMuted(true);
    const sessionNonce = ++screenSessionNonceRef.current;
    try {
      await sendFreshScreenRequestSignal({ forceNewPairing: true, sessionNonce });
    } catch (err) {
      setScreenError(
        formatSafeFirebaseError(
          err,
          'Não foi possível enviar pedido de tela.',
        ),
      );
    }
  }, [cleanupScreenMedia, peerUid, roomCode, sendFreshScreenRequestSignal, userUid]);

  const retryScreenConnection = useCallback(async () => {
    if (!roomCode || !userUid || !peerUid) return;
    if (
      screenReconnectingInFlightRef.current ||
      screenRecoveryStateRef.current === 'reconnecting'
    ) {
      return;
    }

    userStoppedScreenRef.current = false;
    clearScreenRecoveryTimers();
    disposeScreenPeerConnectionOnly();
    const sessionNonce = ++screenSessionNonceRef.current;

    screenViewOpenRef.current = true;
    setScreenViewOpen(true);
    screenRecoveryStateRef.current = 'reconnecting';
    setScreenRecoveryState('reconnecting');
    screenReconnectingInFlightRef.current = true;
    setScreenError(null);
    setScreenConnPhase('connecting');

    try {
      const sent = await sendFreshScreenRequestSignal({
        forceNewPairing: true,
        sessionNonce,
      });
      if (
        !sent ||
        screenSessionNonceRef.current !== sessionNonce ||
        userStoppedScreenRef.current ||
        !screenViewOpenRef.current
      ) {
        return;
      }

      screenExpiryTimerRef.current = window.setTimeout(() => {
        screenExpiryTimerRef.current = null;
        if (
          screenSessionNonceRef.current !== sessionNonce ||
          userStoppedScreenRef.current ||
          !screenViewOpenRef.current
        ) {
          return;
        }
        const latestSignal = screenSignalRef.current;
        const acceptedNewOffer =
          latestSignal?.status === 'accepted' &&
          latestSignal.fromUid === peerUidRef.current &&
          Boolean(latestSignal.offerSdp);
        if (!acceptedNewOffer) {
          setScreenError('Sem resposta do outro aparelho.');
          markScreenRecoveryTimedOut(true);
        }
      }, RECONNECT_RESPONSE_TIMEOUT_MS);
    } catch (err) {
      suppressScreenSignalEndedRef.current = false;
      setScreenError(
        formatSafeFirebaseError(err, 'Não foi possível solicitar nova transmissão.'),
      );
      markScreenRecoveryTimedOut();
    } finally {
      screenReconnectingInFlightRef.current = false;
    }
  }, [
    clearScreenRecoveryTimers,
    disposeScreenPeerConnectionOnly,
    markScreenRecoveryTimedOut,
    peerUid,
    roomCode,
    sendFreshScreenRequestSignal,
    userUid,
  ]);

  const handleStartLocalScreen = useCallback(async () => {
    if (!roomCode || !userUid || !peerUid) return;
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError(
        'Este WebView Android não permite captura de tela pela web. A transmissão real sai do outro aparelho (MediaProjection nativo).',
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

      await clearCandidates(roomCode, 'screen').catch(() => {});
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;
      screenIceQueueRef.current.clear();
      setScreenConnPhase('connecting');

      attachPeerStateMonitoring(pc, setScreenConnPhase, (phase) => {
        if (phase === 'failed') {
          setScreenError('Falha na conexão P2P durante transmissão de tela.');
        }
      });

      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'screen', userUid, event.candidate).catch(
            () => {},
          );
        }
      };
      screenCandidatesUnsubRef.current = subscribeRemoteCandidates(
        roomCode,
        'screen',
        userUid,
        (candidate) => {
          void addOrQueueIceCandidate(pc, screenIceQueueRef.current, candidate);
        },
      );

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await writeSignal(roomCode, 'screen', {
        type: 'screen_share',
        status: 'accepted',
        fromUid: userUid,
        toUid: peerUid,
        offerSdp: offer.sdp ?? null,
        answerSdp: null,
      });
    } catch (err) {
      cleanupScreenMedia();
      setScreenError(
        formatSafeFirebaseError(err, 'Transmissão cancelada ou não autorizada.'),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachPeerStateMonitoring, cleanupScreenMedia, peerUid, roomCode, userUid]);

  const handleRejectScreen = useCallback(async () => {
    if (!roomCode || !screenSignal) return;
    userStoppedScreenRef.current = true;
    screenSessionNonceRef.current += 1;
    await writeSignal(roomCode, 'screen', {
      ...screenSignal,
      status: 'rejected',
      offerSdp: null,
      answerSdp: null,
    }).catch(() => {});
    cleanupScreenMedia();
  }, [cleanupScreenMedia, roomCode, screenSignal]);

  const handleStartScreenShareMic = useCallback(async () => {
    if (screenShareMicActiveRef.current || isScreenMicSessionRef.current) return;
    const cameraWasActive =
      screenShareCameraActiveRef.current || isScreenCameraSessionRef.current;
    try {
      if (cameraWasActive) {
        const existingAudio = localCallStreamRef.current
          ?.getAudioTracks()
          .filter((t) => t.readyState === 'live');
        if (existingAudio && existingAudio.length > 0) {
          existingAudio.forEach((t) => {
            t.enabled = true;
          });
          isScreenMicSessionRef.current = true;
          screenShareMicActiveRef.current = true;
          setScreenShareMicActive(true);
          setMicMuted(false);
          return;
        }
        await handleStartCall('video_call', 'sendrecv', true, true);
      } else {
        await handleStartCall('audio_call', 'sendrecv', true);
      }
    } catch (err) {
      isScreenMicSessionRef.current = false;
      screenShareMicActiveRef.current = false;
      setScreenShareMicActive(false);
      throw err;
    }
  }, [handleStartCall]);

  const handleStopScreenShareMic = useCallback(async () => {
    isScreenMicSessionRef.current = false;
    screenShareMicActiveRef.current = false;
    setScreenShareMicActive(false);
    if (screenShareCameraActiveRef.current || isScreenCameraSessionRef.current) {
      localCallStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = false;
      });
      setMicMuted(true);
      return;
    }
    await handleEndCall();
  }, [handleEndCall]);

  const handleToggleScreenShareMic = useCallback(async () => {
    if (screenShareMicActiveRef.current || isScreenMicSessionRef.current) {
      await handleStopScreenShareMic();
    } else {
      await handleStartScreenShareMic();
    }
  }, [handleStartScreenShareMic, handleStopScreenShareMic]);

  const handleStartScreenShareCamera = useCallback(async () => {
    if (screenShareCameraActiveRef.current || isScreenCameraSessionRef.current) return;
    const micWasActive =
      screenShareMicActiveRef.current || isScreenMicSessionRef.current;
    try {
      if (micWasActive) {
        await handleStartCall('video_call', 'sendrecv', true, true);
      } else {
        await handleStartCall('video_call', 'recvonly', false, true);
      }
    } catch (err) {
      isScreenCameraSessionRef.current = false;
      screenShareCameraActiveRef.current = false;
      setScreenShareCameraActive(false);
      throw err;
    }
  }, [handleStartCall]);

  const handleStopScreenShareCamera = useCallback(async () => {
    const micWasActive =
      screenShareMicActiveRef.current || isScreenMicSessionRef.current;
    isScreenCameraSessionRef.current = false;
    screenShareCameraActiveRef.current = false;
    setScreenShareCameraActive(false);
    if (micWasActive) {
      await handleStartCall('audio_call', 'sendrecv', true);
    } else {
      await handleEndCall();
    }
  }, [handleEndCall, handleStartCall]);

  const handleToggleScreenShareCamera = useCallback(async () => {
    if (screenShareCameraActiveRef.current || isScreenCameraSessionRef.current) {
      await handleStopScreenShareCamera();
    } else {
      await handleStartScreenShareCamera();
    }
  }, [handleStartScreenShareCamera, handleStopScreenShareCamera]);

  const handleStopScreen = useCallback(async () => {
    if (
      screenShareMicActiveRef.current ||
      isScreenMicSessionRef.current ||
      screenShareCameraActiveRef.current ||
      isScreenCameraSessionRef.current
    ) {
      void handleEndCall();
    }
    userStoppedScreenRef.current = true;
    screenSessionNonceRef.current += 1;
    suppressScreenSignalEndedRef.current = false;
    clearScreenRecoveryTimers();
    const activeRoom = roomCodeRef.current;
    const activeUid = userUidRef.current;
    const activePeer = peerUidRef.current;
    const activeSignal = screenSignalRef.current;
    const fromUid = activeSignal?.fromUid || activeUid;
    const toUid = activeSignal?.toUid || activePeer;
    if (activeRoom && fromUid && toUid && fromUid !== toUid) {
      await writeSignal(activeRoom, 'screen', {
        type: 'screen_share',
        status: 'ended',
        fromUid,
        toUid,
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }
    if (activeRoom) {
      void clearCandidates(activeRoom, 'screen').catch(() => {});
    }
    cleanupScreenMedia();
    onScreenEndedModal?.();
  }, [cleanupScreenMedia, clearScreenRecoveryTimers, handleEndCall, onScreenEndedModal]);

  // Comandos P2P diretos para lanterna e inversão de câmera no app E
  const sendDeviceControl = useCallback(
    (payload: DeviceControlPayload): boolean => {
      const channel = callDataChannelRef.current;
      const silent = payload.type === 'torch' || payload.type === 'request_lock_state';
      if (!channel || channel.readyState !== 'open') {
        if (!silent) {
          showTimedControlFeedback(
            'Canal de controle ainda não está aberto.',
            3000,
          );
        }
        return false;
      }
      try {
        channel.send(JSON.stringify(payload));
        return true;
      } catch {
        if (!silent) {
          showTimedControlFeedback('Não foi possível enviar o comando.', 3000);
        }
        return false;
      }
    },
    [showTimedControlFeedback],
  );

  const requestLockStateProbe = useCallback((): boolean => {
    return sendDeviceControl({ type: 'request_lock_state' });
  }, [sendDeviceControl]);

  const handleToggleTorch = useCallback(() => {
    if (torchPending) return;
    const next = !confirmedTorchOnRef.current;
    if (sendDeviceControl({ type: 'torch', enabled: next })) {
      setTorchPending(true);
      if (torchPendingTimerRef.current !== null) {
        window.clearTimeout(torchPendingTimerRef.current);
      }
      // Sem mensagem em caso de espera ou falha; o ícone laranja confirma quando ativo.
      torchPendingTimerRef.current = window.setTimeout(() => {
        torchPendingTimerRef.current = null;
        setTorchPending(false);
        setTorchOn(confirmedTorchOnRef.current);
      }, TORCH_ACK_TIMEOUT_MS);
    }
  }, [sendDeviceControl, torchPending]);

  const handleSwitchCamera = useCallback(() => {
    if (sendDeviceControl({ type: 'switch_camera' })) {
      showTimedControlFeedback('Alternando câmera…', 2500);
    }
  }, [sendDeviceControl, showTimedControlFeedback]);

  const handleSwitchLocalCamera = useCallback(async () => {
    if (switchingLocalCameraRef.current) return;
    const currentStream = localCallStreamRef.current;
    const oldVideoTrack = currentStream?.getVideoTracks()[0] ?? null;
    if (!currentStream || !oldVideoTrack) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showTimedControlFeedback('Câmera local indisponível neste aparelho.', 2500);
      return;
    }

    const detectedFacing = oldVideoTrack.getSettings?.().facingMode;
    const currentFacing: 'user' | 'environment' =
      detectedFacing === 'environment'
        ? 'environment'
        : detectedFacing === 'user'
          ? 'user'
          : localFacingModeRef.current;
    const nextFacing: 'user' | 'environment' =
      currentFacing === 'user' ? 'environment' : 'user';

    switchingLocalCameraRef.current = true;
    setSwitchingLocalCamera(true);
    let oldTrackStopped = false;
    let newStream: MediaStream | null = null;

    try {
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { exact: nextFacing } },
        });
      } catch (firstErr) {
        const errName = firstErr instanceof Error ? firstErr.name : '';
        if (errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError') {
          throw firstErr;
        }
        // Em Android WebView, a câmera atual precisa ser liberada antes de abrir a outra.
        oldVideoTrack.stop();
        oldTrackStopped = true;
        await new Promise((resolve) => window.setTimeout(resolve, 120));
        try {
          newStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { exact: nextFacing } },
          });
        } catch (secondErr) {
          const secondName = secondErr instanceof Error ? secondErr.name : '';
          if (
            secondName !== 'OverconstrainedError' &&
            secondName !== 'ConstraintNotSatisfiedError'
          ) {
            newStream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: { facingMode: { ideal: nextFacing } },
            });
          } else {
            throw secondErr;
          }
        }
      }

      const newVideoTrack = newStream?.getVideoTracks()[0] ?? null;
      if (!newVideoTrack) {
        throw new Error('Sem faixa de vídeo ao alternar câmera local.');
      }

      newVideoTrack.enabled = !cameraMutedRef.current;

      const pc = callPcRef.current;
      const videoSender = pc
        ?.getSenders()
        .find((sender) => sender.track?.kind === 'video' || (!sender.track && oldVideoTrack.kind === 'video'));
      if (videoSender) {
        await videoSender.replaceTrack(newVideoTrack);
      }

      if (!oldTrackStopped) {
        oldVideoTrack.stop();
        oldTrackStopped = true;
      }

      const updatedStream = new MediaStream([
        ...currentStream.getAudioTracks(),
        newVideoTrack,
      ]);
      localFacingModeRef.current = nextFacing;
      setLocalFacingMode(nextFacing);
      setLocalCallStream(updatedStream);
      showTimedControlFeedback(
        nextFacing === 'environment' ? 'Sua câmera: traseira' : 'Sua câmera: frontal',
        2200,
      );
    } catch {
      if (newStream) {
        newStream.getTracks().forEach((t) => t.stop());
      }
      if (oldTrackStopped) {
        // Restaura a câmera anterior caso a troca falhe para não interromper a chamada.
        try {
          const restored = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: currentFacing } },
          });
          const restoredTrack = restored.getVideoTracks()[0];
          if (restoredTrack) {
            restoredTrack.enabled = !cameraMutedRef.current;
            const pc = callPcRef.current;
            const videoSender = pc
              ?.getSenders()
              .find((sender) => sender.track?.kind === 'video' || !sender.track);
            if (videoSender) {
              await videoSender.replaceTrack(restoredTrack);
            }
            const latestAudio = localCallStreamRef.current?.getAudioTracks() ?? [];
            setLocalCallStream(new MediaStream([...latestAudio, restoredTrack]));
          }
        } catch {
          // Mantém a chamada ativa mesmo se a restauração local falhar.
        }
      }
      showTimedControlFeedback('Não foi possível alternar a câmera deste aparelho.', 2500);
    } finally {
      switchingLocalCameraRef.current = false;
      setSwitchingLocalCamera(false);
    }
  }, [showTimedControlFeedback]);

  const sendScreenRemoteCommand = useCallback(
    (payload:
      | { type: 'remote_control_ping' }
      | { type: 'remote_tap'; x: number; y: number }
      | { type: 'remote_swipe'; points: Array<[number, number]>; durationMs: number }
      | { type: 'remote_nav'; action: 'back' | 'home' | 'recents' },
    ): boolean => {
      const dc = screenDataChannelRef.current;
      if (!dc || dc.readyState !== 'open') {
        return false;
      }
      try {
        dc.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    },
    [],
  );

  retryCameraFnRef.current = retryCameraConnection;
  retryScreenFnRef.current = retryScreenConnection;

  return {
    hasTurnServer,
    localCallStream,
    remoteCallStream,
    cameraStreamReady,
    cameraViewOpen,
    cameraRecoveryState,
    liveLockState,
    callConnPhase,
    callDataChannelState,
    controlFeedback,
    callDurationSec,
    torchOn,
    torchPending,
    micMuted,
    cameraMuted,
    callError,
    localScreenStream,
    remoteScreenStream,
    screenStreamReady,
    screenViewOpen,
    screenRecoveryState,
    screenConnPhase,
    screenError,
    handleStartCall,
    handleAcceptCall,
    handleRejectCall,
    handleEndCall,
    handleToggleMic,
    handleToggleCamera,
    screenShareMicActive,
    screenShareCameraActive,
    remoteControlAvailable,
    remoteControlFeedback,
    sendScreenRemoteCommand,
    handleToggleScreenShareMic,
    handleToggleScreenShareCamera,
    handleStopScreenShareCamera,
    handleRequestScreen,
    retryCameraConnection,
    confirmCameraFramesRecovered,
    getCameraInboundVideoStats,
    retryScreenConnection,
    handleAppLeftDuringScreenShare,
    handleAppReturnedDuringScreenShare,
    handleRemoteLockedDuringScreenShare,
    confirmScreenFramesRecovered,
    getScreenInboundVideoStats,
    handleStartLocalScreen,
    handleRejectScreen,
    handleStopScreen,
    handleToggleTorch,
    handleSwitchCamera,
    requestLockStateProbe,
    localFacingMode,
    handleSwitchLocalCamera,
    switchingLocalCamera,
    cleanupAllMedia,
  };
}
