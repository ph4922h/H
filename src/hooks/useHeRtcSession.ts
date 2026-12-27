import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveDeviceLockReading } from '../lib/connectionState';
import { formatSafeFirebaseError } from '../lib/firebase';
import {
  CAMERA_RECONNECT_WINDOW_MS,
  IceCandidateQueue,
  MEDIA_REQUEST_TIMEOUT_MS,
  SCREEN_RECONNECT_WINDOW_MS,
  addOrQueueIceCandidate,
  describeDeviceControlError,
  describeRtcState,
  flushIceCandidateQueue,
  getScreenReconnectDelayMs,
  hasTurnServerConfigured,
  isScreenRecoveryExpired,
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
  const [callError, setCallError] = useState<string | null>(null);

  const callPcRef = useRef<RTCPeerConnection | null>(null);
  const callDataChannelRef = useRef<RTCDataChannel | null>(null);
  const callCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const callIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const callTimeoutRef = useRef<number | null>(null);

  const confirmedTorchOnRef = useRef(false);
  const controlFeedbackTimerRef = useRef<number | null>(null);
  const torchPendingTimerRef = useRef<number | null>(null);
  const cameraViewOpenRef = useRef(false);
  const userEndedCallRef = useRef(false);
  const lastCallDirectionRef = useRef<MediaCallDirection>('recvonly');
  const cameraExpiryTimerRef = useRef<number | null>(null);
  const canRequestRemoteMediaRef = useRef(canRequestRemoteMedia);
  const remoteMediaBlockedReasonRef = useRef(remoteMediaBlockedReason);
  const onLiveLockStateRef = useRef(onLiveLockState);
  canRequestRemoteMediaRef.current = canRequestRemoteMedia;
  remoteMediaBlockedReasonRef.current = remoteMediaBlockedReason;
  onLiveLockStateRef.current = onLiveLockState;

  // Transmissão de tela + janela de reconexão automática de 3s
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [screenStreamReady, setScreenStreamReady] = useState(false);
  const [screenViewOpen, setScreenViewOpen] = useState(false);
  const [screenRecoveryState, setScreenRecoveryState] =
    useState<ScreenRecoveryState>('idle');
  const [screenConnPhase, setScreenConnPhase] = useState<PeerConnPhase>('idle');
  const [screenError, setScreenError] = useState<string | null>(null);

  const screenPcRef = useRef<RTCPeerConnection | null>(null);
  const screenCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const screenIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const screenTimeoutRef = useRef<number | null>(null);

  const screenViewOpenRef = useRef(false);
  const screenRecoveryStateRef = useRef<ScreenRecoveryState>('idle');
  const screenRecoveryStartedAtRef = useRef<number | null>(null);
  const screenReconnectAttemptRef = useRef(0);
  const screenReconnectTimerRef = useRef<number | null>(null);
  const screenExpiryTimerRef = useRef<number | null>(null);
  const screenReconnectingInFlightRef = useRef(false);
  const userStoppedScreenRef = useRef(false);
  const screenSessionNonceRef = useRef(0);
  const suppressScreenSignalEndedRef = useRef(false);
  const screenUnlockPollTimerRef = useRef<number | null>(null);

  const roomCodeRef = useRef(roomCode);
  const userUidRef = useRef(userUid);
  const peerUidRef = useRef(peerUid);
  const screenSignalRef = useRef(screenSignal);
  roomCodeRef.current = roomCode;
  userUidRef.current = userUid;
  peerUidRef.current = peerUid;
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

  const clearScreenRecoveryTimers = useCallback(() => {
    if (screenReconnectTimerRef.current !== null) {
      window.clearTimeout(screenReconnectTimerRef.current);
      screenReconnectTimerRef.current = null;
    }
    if (screenExpiryTimerRef.current !== null) {
      window.clearTimeout(screenExpiryTimerRef.current);
      screenExpiryTimerRef.current = null;
    }
    if (screenUnlockPollTimerRef.current !== null) {
      window.clearInterval(screenUnlockPollTimerRef.current);
      screenUnlockPollTimerRef.current = null;
    }
    screenReconnectingInFlightRef.current = false;
  }, []);

  const clearCameraExpiryTimer = useCallback(() => {
    if (cameraExpiryTimerRef.current !== null) {
      window.clearTimeout(cameraExpiryTimerRef.current);
      cameraExpiryTimerRef.current = null;
    }
  }, []);

  const disposeCallPeerConnectionOnly = useCallback(() => {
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
      callPcRef.current.close();
      callPcRef.current = null;
    }
    setRemoteCallStream(null);
    setCameraStreamReady(false);
  }, [clearCallTimeout, clearControlTimers]);

  const markCameraRecoveryTimedOut = useCallback(() => {
    clearCameraExpiryTimer();
    disposeCallPeerConnectionOnly();
    setCameraRecoveryState('timed_out');
    setCallConnPhase('failed');
  }, [clearCameraExpiryTimer, disposeCallPeerConnectionOnly]);

  const confirmCameraFramesRecovered = useCallback(() => {
    clearCameraExpiryTimer();
    setCameraRecoveryState('idle');
    setCallError(null);
    setCallConnPhase('connected');
  }, [clearCameraExpiryTimer]);

  const getCameraInboundVideoStats = useCallback(async (): Promise<number> => {
    const pc = callPcRef.current;
    if (!pc) return 0;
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
    clearCallTimeout();
    clearControlTimers();
    callCandidatesUnsubRef.current?.();
    callCandidatesUnsubRef.current = null;
    callIceQueueRef.current.clear();
    if (callDataChannelRef.current) {
      callDataChannelRef.current.onopen = null;
      callDataChannelRef.current.onclose = null;
      callDataChannelRef.current.onerror = null;
      callDataChannelRef.current.onmessage = null;
      callDataChannelRef.current.close();
      callDataChannelRef.current = null;
    }
    if (callPcRef.current) {
      callPcRef.current.onconnectionstatechange = null;
      callPcRef.current.oniceconnectionstatechange = null;
      callPcRef.current.onicecandidate = null;
      callPcRef.current.ontrack = null;
      callPcRef.current.ondatachannel = null;
      callPcRef.current.close();
      callPcRef.current = null;
    }
    setLocalCallStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setRemoteCallStream(null);
    if (cameraExpiryTimerRef.current !== null) {
      window.clearTimeout(cameraExpiryTimerRef.current);
      cameraExpiryTimerRef.current = null;
    }
    cameraViewOpenRef.current = false;
    setCameraViewOpen(false);
    setCameraRecoveryState('idle');
    setCameraStreamReady(false);
    setCallConnPhase('idle');
    setCallDataChannelState('closed');
    setControlFeedback(null);
    setLiveLockState(null);
    onLiveLockStateRef.current?.(null);
    confirmedTorchOnRef.current = false;
    setTorchOn(false);
    setTorchPending(false);
    setMicMuted(false);
    setCameraMuted(false);
  }, [clearCallTimeout, clearControlTimers]);

  const cleanupScreenMedia = useCallback(() => {
    clearScreenRecoveryTimers();
    disposeScreenPeerConnectionOnly();
    screenRecoveryStartedAtRef.current = null;
    screenReconnectAttemptRef.current = 0;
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
  }, [clearScreenRecoveryTimers, disposeScreenPeerConnectionOnly]);

  const cleanupAllMedia = useCallback(() => {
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

  const sendFreshScreenRequestSignal = useCallback(
    async (options?: { forceNewPairing?: boolean }) => {
      const activeRoom = roomCodeRef.current;
      const activeUid = userUidRef.current;
      const activePeer = peerUidRef.current;
      if (!activeRoom || !activeUid || !activePeer) return;

      const forceNewPairing = Boolean(options?.forceNewPairing);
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
        if (
          userStoppedScreenRef.current ||
          !screenViewOpenRef.current ||
          screenRecoveryStateRef.current === 'timed_out'
        ) {
          suppressScreenSignalEndedRef.current = false;
          return;
        }
      }

      await writeSignal(activeRoom, 'screen', {
        type: 'screen_share',
        status: 'ringing',
        fromUid: activeUid,
        toUid: activePeer,
        offerSdp: null,
        answerSdp: null,
      });

      if (shouldResetSignal) {
        window.setTimeout(() => {
          suppressScreenSignalEndedRef.current = false;
        }, 200);
      }
    },
    [],
  );

  const markScreenRecoveryTimedOut = useCallback(() => {
    if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
    clearScreenRecoveryTimers();
    disposeScreenPeerConnectionOnly();
    screenRecoveryStateRef.current = 'timed_out';
    setScreenRecoveryState('timed_out');
    setScreenConnPhase('failed');

    const activeRoom = roomCodeRef.current;
    const activeUid = userUidRef.current;
    const activePeer = peerUidRef.current;
    const activeSignal = screenSignalRef.current;
    if (activeRoom && activeUid && activePeer && activeSignal?.status === 'ringing') {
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
          window.setTimeout(() => {
            suppressScreenSignalEndedRef.current = false;
          }, 200);
        });
    }
  }, [clearScreenRecoveryTimers, disposeScreenPeerConnectionOnly]);

  const scheduleScreenReconnectTick = useCallback(
    (preferRestartIce: boolean) => {
      if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
      if (screenRecoveryStateRef.current === 'timed_out') return;
      if (isScreenRecoveryExpired(screenRecoveryStartedAtRef.current)) {
        markScreenRecoveryTimedOut();
        return;
      }
      if (
        screenReconnectTimerRef.current !== null ||
        screenReconnectingInFlightRef.current
      ) {
        return;
      }

      const attempt = screenReconnectAttemptRef.current;
      const delayMs = getScreenReconnectDelayMs(attempt);

      screenReconnectTimerRef.current = window.setTimeout(() => {
        screenReconnectTimerRef.current = null;
        if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
        if (isScreenRecoveryExpired(screenRecoveryStartedAtRef.current)) {
          markScreenRecoveryTimedOut();
          return;
        }

        const currentPc = screenPcRef.current;
        const canRestartIce =
          preferRestartIce &&
          attempt === 0 &&
          currentPc !== null &&
          currentPc.signalingState !== 'closed' &&
          currentPc.connectionState !== 'closed' &&
          typeof currentPc.restartIce === 'function' &&
          Boolean(
            remoteScreenStream
              ?.getVideoTracks()
              .some((track) => track.readyState === 'live'),
          );

        if (canRestartIce) {
          screenReconnectAttemptRef.current += 1;
          try {
            currentPc.restartIce();
          } catch {
            // Caso restartIce falhe, próxima tentativa recria a negociação
          }
          scheduleScreenReconnectTick(false);
          return;
        }

        const currentSignal = screenSignalRef.current;
        const alreadyWaitingForOffer =
          currentSignal?.status === 'ringing' &&
          currentSignal.fromUid === userUidRef.current;

        if (alreadyWaitingForOffer || !canRequestRemoteMediaRef.current) {
          screenReconnectAttemptRef.current += 1;
          scheduleScreenReconnectTick(false);
          return;
        }

        screenReconnectingInFlightRef.current = true;
        screenReconnectAttemptRef.current += 1;
        disposeScreenPeerConnectionOnly();

        void sendFreshScreenRequestSignal()
          .catch(() => {})
          .finally(() => {
            screenReconnectingInFlightRef.current = false;
            if (
              !userStoppedScreenRef.current &&
              screenViewOpenRef.current &&
              screenRecoveryStateRef.current === 'reconnecting'
            ) {
              scheduleScreenReconnectTick(false);
            }
          });
      }, delayMs);
    },
    [
      disposeScreenPeerConnectionOnly,
      markScreenRecoveryTimedOut,
      remoteScreenStream,
      sendFreshScreenRequestSignal,
    ],
  );

  const enterScreenRecoveryWindow = useCallback(
    (
      reason:
        | 'ice_disconnected'
        | 'track_ended'
        | 'signal_ended'
        | 'pc_failed'
        | 'app_backgrounded'
        | 'remote_locked',
    ) => {
      if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
      if (screenRecoveryStateRef.current === 'timed_out') return;

      const now = Date.now();
      if (screenRecoveryStartedAtRef.current === null) {
        screenRecoveryStartedAtRef.current = now;
        screenReconnectAttemptRef.current = 0;
        if (screenExpiryTimerRef.current !== null) {
          window.clearTimeout(screenExpiryTimerRef.current);
        }
        screenExpiryTimerRef.current = window.setTimeout(() => {
          screenExpiryTimerRef.current = null;
          markScreenRecoveryTimedOut();
        }, SCREEN_RECONNECT_WINDOW_MS);
      } else if (isScreenRecoveryExpired(screenRecoveryStartedAtRef.current, now)) {
        markScreenRecoveryTimedOut();
        return;
      }

      screenRecoveryStateRef.current = 'reconnecting';
      setScreenRecoveryState('reconnecting');
      setScreenConnPhase('reconnecting');
      setScreenError(null);

      if (
        reason === 'track_ended' ||
        reason === 'signal_ended' ||
        reason === 'pc_failed' ||
        reason === 'remote_locked'
      ) {
        disposeScreenPeerConnectionOnly();
      }

      scheduleScreenReconnectTick(
        reason === 'ice_disconnected' || reason === 'app_backgrounded',
      );
    },
    [
      disposeScreenPeerConnectionOnly,
      markScreenRecoveryTimedOut,
      scheduleScreenReconnectTick,
    ],
  );

  const handleAppLeftDuringScreenShare = useCallback(() => {
    if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
    if (screenRecoveryStateRef.current === 'timed_out') return;
    enterScreenRecoveryWindow('app_backgrounded');
  }, [enterScreenRecoveryWindow]);

  const handleAppReturnedDuringScreenShare = useCallback(() => {
    if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
    if (screenRecoveryStateRef.current !== 'reconnecting') return;
    const startedAt = screenRecoveryStartedAtRef.current;
    if (startedAt === null) return;
    const now = Date.now();
    if (isScreenRecoveryExpired(startedAt, now)) {
      markScreenRecoveryTimedOut();
      return;
    }
    if (screenExpiryTimerRef.current !== null) {
      window.clearTimeout(screenExpiryTimerRef.current);
    }
    const remainingMs = Math.max(50, SCREEN_RECONNECT_WINDOW_MS - (now - startedAt));
    screenExpiryTimerRef.current = window.setTimeout(() => {
      screenExpiryTimerRef.current = null;
      markScreenRecoveryTimedOut();
    }, remainingMs);
    scheduleScreenReconnectTick(false);
  }, [markScreenRecoveryTimedOut, scheduleScreenReconnectTick]);

  const handleRemoteLockedDuringScreenShare = useCallback(() => {
    if (userStoppedScreenRef.current || !screenViewOpenRef.current) return;
    if (screenRecoveryStateRef.current !== 'idle') return;
    enterScreenRecoveryWindow('remote_locked');
  }, [enterScreenRecoveryWindow]);

  const confirmScreenFramesRecovered = useCallback(() => {
    clearScreenRecoveryTimers();
    screenRecoveryStartedAtRef.current = null;
    screenReconnectAttemptRef.current = 0;
    screenRecoveryStateRef.current = 'idle';
    setScreenRecoveryState('idle');
    setScreenError(null);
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

  // Timeout honesto quando H envia pedido de chamada e E não responde
  useEffect(() => {
    clearCallTimeout();
    if (
      !roomCode ||
      !userUid ||
      !callSignal ||
      callSignal.status !== 'ringing' ||
      callSignal.fromUid !== userUid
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
  }, [callSignal, clearCallTimeout, cleanupCallMedia, roomCode, userUid]);

  // Timeout inicial quando o viewer de tela ainda não está aberto;
  // quando o viewer está aberto, a janela de 3s assume o controle.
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

  // Aplicar SDP answer em chamadas e esvaziar fila de ICE candidates
  useEffect(() => {
    const pc = callPcRef.current;
    if (!pc || !callSignal || !userUid) return;

    if (
      shouldApplyAnswerSdp({
        channel: 'call',
        signal: callSignal,
        myUid: userUid,
        hasRemoteDescription: Boolean(pc.currentRemoteDescription),
      }) &&
      callSignal.answerSdp
    ) {
      clearCallTimeout();
      setCallConnPhase('connecting');
      void pc
        .setRemoteDescription({ type: 'answer', sdp: callSignal.answerSdp })
        .then(() => flushIceCandidateQueue(pc, callIceQueueRef.current))
        .catch((err) => {
          setCallError(
            formatSafeFirebaseError(err, 'Falha ao aplicar resposta WebRTC.'),
          );
          setCallConnPhase('failed');
        });
    }

    if (callSignal.status === 'ended' || callSignal.status === 'rejected') {
      if (cameraViewOpenRef.current && !userEndedCallRef.current) {
        markCameraRecoveryTimedOut();
      } else {
        cleanupCallMedia();
      }
    }
  }, [callSignal, cleanupCallMedia, clearCallTimeout, userUid]);

  // Aplicar SDP answer ou tratar queda/encerramento na transmissão de tela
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
            enterScreenRecoveryWindow('pc_failed');
          } else {
            setScreenConnPhase('failed');
          }
        });
    }

    if (screenSignal.status === 'ended' || screenSignal.status === 'rejected') {
      if (suppressScreenSignalEndedRef.current) {
        return;
      }
      if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
        enterScreenRecoveryWindow('signal_ended');
      } else {
        cleanupScreenMedia();
      }
    }
  }, [
    cleanupScreenMedia,
    clearScreenTimeout,
    enterScreenRecoveryWindow,
    screenSignal,
    userUid,
  ]);

  // Quando H recebe oferta de tela autorizada por E (fromUid: E, toUid: H, status: 'accepted')
  useEffect(() => {
    if (
      !roomCode ||
      !userUid ||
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
    userStoppedScreenRef.current = false;

    const sessionNonce = ++screenSessionNonceRef.current;

    if (
      screenViewOpenRef.current &&
      screenRecoveryStateRef.current === 'reconnecting' &&
      screenExpiryTimerRef.current !== null
    ) {
      window.clearTimeout(screenExpiryTimerRef.current);
      screenRecoveryStartedAtRef.current = Date.now();
      screenExpiryTimerRef.current = window.setTimeout(() => {
        screenExpiryTimerRef.current = null;
        markScreenRecoveryTimedOut();
      }, SCREEN_RECONNECT_WINDOW_MS);
    }

    const connectReceiver = async () => {
      setScreenError(null);
      setScreenConnPhase('connecting');
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;
      screenIceQueueRef.current.clear();

      attachPeerStateMonitoring(pc, setScreenConnPhase, (phase) => {
        if (screenSessionNonceRef.current !== sessionNonce) return;
        if (phase === 'reconnecting') {
          if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
            enterScreenRecoveryWindow('ice_disconnected');
          }
        } else if (phase === 'failed') {
          if (screenViewOpenRef.current && !userStoppedScreenRef.current) {
            enterScreenRecoveryWindow('pc_failed');
          } else {
            setScreenError(
              'Não foi possível estabelecer conexão direta P2P para a tela.',
            );
          }
        }
      });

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
              enterScreenRecoveryWindow('track_ended');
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
        enterScreenRecoveryWindow('pc_failed');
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
    enterScreenRecoveryWindow,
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
    ) => {
      if (!roomCode || !userUid || !peerUid) return;
      if (!canRequestRemoteMediaRef.current) {
        setCallError(
          remoteMediaBlockedReasonRef.current ??
            'Aguardando confirmação recente de que o outro aparelho está desbloqueado.',
        );
        return;
      }
      userEndedCallRef.current = false;
      lastCallDirectionRef.current = direction;
      setCallError(null);
      showTimedControlFeedback(null);
      cleanupCallMedia();

      try {
        let localStream: MediaStream | null = null;
        if (direction === 'sendrecv') {
          if (!navigator.mediaDevices?.getUserMedia) {
            setCallError(
              'Este dispositivo não suporta captura local de câmera/microfone. Use o modo só receber.',
            );
            return;
          }
          localStream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: type === 'video_call',
          });
          setLocalCallStream(localStream);
        }

        await clearCandidates(roomCode, 'call').catch(() => {});
        const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
        callPcRef.current = pc;
        callIceQueueRef.current.clear();
        setCallConnPhase('connecting');

        attachPeerStateMonitoring(pc, setCallConnPhase, (phase) => {
          if (!cameraViewOpenRef.current || userEndedCallRef.current) {
            if (phase === 'failed') {
              setCallError(
                'Não foi possível conectar o áudio/vídeo diretamente entre os aparelhos.',
              );
            }
            return;
          }
          if (phase === 'connected') {
            clearCameraExpiryTimer();
            setCameraRecoveryState('idle');
          } else if (phase === 'reconnecting') {
            setCameraRecoveryState('reconnecting');
            if (!cameraExpiryTimerRef.current) {
              cameraExpiryTimerRef.current = window.setTimeout(() => {
                cameraExpiryTimerRef.current = null;
                markCameraRecoveryTimedOut();
              }, CAMERA_RECONNECT_WINDOW_MS);
            }
          } else if (phase === 'failed' || phase === 'closed') {
            markCameraRecoveryTimedOut();
          }
        });

        const dc = pc.createDataChannel('controls');
        attachDataChannelHandlers(dc);

        if (localStream) {
          localStream.getTracks().forEach((track) => pc.addTrack(track, localStream!));
        } else {
          pc.addTransceiver('audio', { direction: 'recvonly' });
          if (type === 'video_call') {
            pc.addTransceiver('video', { direction: 'recvonly' });
          }
        }

        const inbound = new MediaStream();
        setRemoteCallStream(inbound);
        pc.ontrack = (event) => {
          const tracks = event.streams[0]?.getTracks() ?? [event.track];
          tracks.forEach((track) => {
            if (!inbound.getTrackById(track.id)) {
              inbound.addTrack(track);
            }
          });
          if (type === 'video_call' && inbound.getVideoTracks().length > 0) {
            setCameraStreamReady(true);
            cameraViewOpenRef.current = true;
            setCameraViewOpen(true);
            setCameraRecoveryState('idle');
            onCameraReady?.();
            inbound.getVideoTracks().forEach((vt) => {
              vt.onended = () => {
                if (cameraViewOpenRef.current && !userEndedCallRef.current) {
                  markCameraRecoveryTimedOut();
                }
              };
            });
          }
        };

        pc.onicecandidate = (event) => {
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
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
          }
        });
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
    if (!canRequestRemoteMediaRef.current) {
      setCallError(
        remoteMediaBlockedReasonRef.current ||
          'Outro aparelho bloqueado ou sem confirmação recente de desbloqueio.',
      );
      markCameraRecoveryTimedOut();
      return;
    }
    userEndedCallRef.current = false;
    clearCameraExpiryTimer();
    disposeCallPeerConnectionOnly();
    cameraViewOpenRef.current = true;
    setCameraViewOpen(true);
    setCameraRecoveryState('reconnecting');
    setCallError(null);
    setCallConnPhase('connecting');
    cameraExpiryTimerRef.current = window.setTimeout(() => {
      cameraExpiryTimerRef.current = null;
      markCameraRecoveryTimedOut();
    }, CAMERA_RECONNECT_WINDOW_MS);
    try {
      await clearCandidates(roomCode, 'call').catch(() => {});
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      callPcRef.current = pc;
      attachPeerStateMonitoring(pc, setCallConnPhase, (phase) => {
        if (!cameraViewOpenRef.current || userEndedCallRef.current) return;
        if (phase === 'connected') {
          clearCameraExpiryTimer();
          setCameraRecoveryState('idle');
        } else if (phase === 'reconnecting') {
          setCameraRecoveryState('reconnecting');
        } else if (phase === 'failed' || phase === 'closed') {
          markCameraRecoveryTimedOut();
        }
      });
      const dc = pc.createDataChannel('controls');
      attachDataChannelHandlers(dc);
      const direction = lastCallDirectionRef.current;
      if (direction === 'sendrecv' && navigator.mediaDevices?.getUserMedia) {
        const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        setLocalCallStream(localStream);
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
      const inbound = new MediaStream();
      setRemoteCallStream(inbound);
      pc.ontrack = (event) => {
        const tracks = event.streams[0]?.getTracks() ?? [event.track];
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
          }
        });
        if (inbound.getVideoTracks().length > 0) {
          setCameraStreamReady(true);
          inbound.getVideoTracks().forEach((vt) => {
            vt.onended = () => {
              if (cameraViewOpenRef.current && !userEndedCallRef.current) {
                markCameraRecoveryTimedOut();
              }
            };
          });
        }
      };
      pc.onicecandidate = (event) => {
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
      await writeSignal(roomCode, 'call', {
        type: 'video_call',
        status: 'ringing',
        fromUid: userUid,
        toUid: peerUid,
        offerSdp: offer.sdp ?? null,
        answerSdp: null,
      });
    } catch (err) {
      setCallError(
        formatSafeFirebaseError(err, 'Não foi possível reconectar à câmera.'),
      );
      markCameraRecoveryTimedOut();
    }
  }, [
    attachDataChannelHandlers,
    attachPeerStateMonitoring,
    clearCameraExpiryTimer,
    disposeCallPeerConnectionOnly,
    markCameraRecoveryTimedOut,
    peerUid,
    roomCode,
    userUid,
  ]);

  const handleEndCall = useCallback(async () => {
    userEndedCallRef.current = true;
    if (roomCode && callSignal) {
      await writeSignal(roomCode, 'call', {
        ...callSignal,
        status: 'ended',
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }
    if (roomCode) {
      void clearCandidates(roomCode, 'call').catch(() => {});
    }
    cleanupCallMedia();
    onCallEndedModal?.();
  }, [callSignal, cleanupCallMedia, onCallEndedModal, roomCode]);

  const handleToggleMic = useCallback(() => {
    if (!localCallStream) return;
    const next = !micMuted;
    localCallStream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  }, [localCallStream, micMuted]);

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
    try {
      await sendFreshScreenRequestSignal({ forceNewPairing: true });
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
    userStoppedScreenRef.current = false;
    clearScreenRecoveryTimers();
    disposeScreenPeerConnectionOnly();
    screenViewOpenRef.current = true;
    setScreenViewOpen(true);
    screenRecoveryStartedAtRef.current = Date.now();
    screenReconnectAttemptRef.current = 0;
    screenRecoveryStateRef.current = 'reconnecting';
    setScreenRecoveryState('reconnecting');
    setScreenError(null);
    setScreenConnPhase('connecting');

    screenExpiryTimerRef.current = window.setTimeout(() => {
      screenExpiryTimerRef.current = null;
      if (!canRequestRemoteMediaRef.current) {
        setScreenError(
          remoteMediaBlockedReasonRef.current ||
            'Outro aparelho bloqueado ou sem confirmação recente de desbloqueio.',
        );
      }
      markScreenRecoveryTimedOut();
    }, SCREEN_RECONNECT_WINDOW_MS);

    const launchFreshPairing = async () => {
      try {
        await sendFreshScreenRequestSignal({ forceNewPairing: true });
      } catch (err) {
        setScreenError(
          formatSafeFirebaseError(err, 'Não foi possível solicitar nova transmissão.'),
        );
      }
    };

    if (!canRequestRemoteMediaRef.current) {
      screenUnlockPollTimerRef.current = window.setInterval(() => {
        if (
          userStoppedScreenRef.current ||
          !screenViewOpenRef.current ||
          screenRecoveryStateRef.current !== 'reconnecting'
        ) {
          if (screenUnlockPollTimerRef.current !== null) {
            window.clearInterval(screenUnlockPollTimerRef.current);
            screenUnlockPollTimerRef.current = null;
          }
          return;
        }
        if (canRequestRemoteMediaRef.current) {
          if (screenUnlockPollTimerRef.current !== null) {
            window.clearInterval(screenUnlockPollTimerRef.current);
            screenUnlockPollTimerRef.current = null;
          }
          void launchFreshPairing();
        }
      }, 200);
      return;
    }

    await launchFreshPairing();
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
    await writeSignal(roomCode, 'screen', {
      ...screenSignal,
      status: 'rejected',
      offerSdp: null,
      answerSdp: null,
    }).catch(() => {});
    cleanupScreenMedia();
  }, [cleanupScreenMedia, roomCode, screenSignal]);

  const handleStopScreen = useCallback(async () => {
    userStoppedScreenRef.current = true;
    if (roomCode && screenSignal) {
      await writeSignal(roomCode, 'screen', {
        ...screenSignal,
        status: 'ended',
        offerSdp: null,
        answerSdp: null,
      }).catch(() => {});
    }
    if (roomCode) {
      void clearCandidates(roomCode, 'screen').catch(() => {});
    }
    cleanupScreenMedia();
    onScreenEndedModal?.();
  }, [cleanupScreenMedia, onScreenEndedModal, roomCode, screenSignal]);

  // Comandos P2P diretos para lanterna e inversão de câmera no app E
  const sendDeviceControl = useCallback(
    (payload: DeviceControlPayload): boolean => {
      const channel = callDataChannelRef.current;
      if (!channel || channel.readyState !== 'open') {
        if (payload.type !== 'torch') {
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
        if (payload.type !== 'torch') {
          showTimedControlFeedback('Não foi possível enviar o comando.', 3000);
        }
        return false;
      }
    },
    [showTimedControlFeedback],
  );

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
    cleanupAllMedia,
  };
}
