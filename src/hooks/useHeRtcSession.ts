import { useCallback, useEffect, useRef, useState } from 'react';
import { formatSafeFirebaseError } from '../lib/firebase';
import {
  IceCandidateQueue,
  MEDIA_REQUEST_TIMEOUT_MS,
  addOrQueueIceCandidate,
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
  onCallEndedModal?: () => void;
  onScreenEndedModal?: () => void;
}

export function useHeRtcSession({
  roomCode,
  userUid,
  peerUid,
  callSignal,
  screenSignal,
  onCameraReady,
  onScreenReady,
  onCallAcceptedModal,
  onCallEndedModal,
  onScreenEndedModal,
}: UseHeRtcSessionParams) {
  const hasTurnServer = hasTurnServerConfigured(DEFAULT_RTC_CONFIGURATION);

  // Chamadas (câmera e microfone)
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(null);
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(null);
  const [cameraStreamReady, setCameraStreamReady] = useState(false);
  const [callConnPhase, setCallConnPhase] = useState<PeerConnPhase>('idle');
  const [callDataChannelState, setCallDataChannelState] =
    useState<DataChannelStatus>('closed');
  const [controlFeedback, setControlFeedback] = useState<string | null>(null);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraMuted, setCameraMuted] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  const callPcRef = useRef<RTCPeerConnection | null>(null);
  const callDataChannelRef = useRef<RTCDataChannel | null>(null);
  const callCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const callIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const callTimeoutRef = useRef<number | null>(null);

  // Transmissão de tela
  const [localScreenStream, setLocalScreenStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [screenStreamReady, setScreenStreamReady] = useState(false);
  const [screenConnPhase, setScreenConnPhase] = useState<PeerConnPhase>('idle');
  const [screenError, setScreenError] = useState<string | null>(null);

  const screenPcRef = useRef<RTCPeerConnection | null>(null);
  const screenCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const screenIceQueueRef = useRef<IceCandidateQueue>(new IceCandidateQueue());
  const screenTimeoutRef = useRef<number | null>(null);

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

  const attachDataChannelHandlers = useCallback((channel: RTCDataChannel) => {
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
      setControlFeedback(null);
    };
    channel.onclose = () => {
      setCallDataChannelState('closed');
    };
    channel.onerror = () => {
      setControlFeedback('Falha no canal de controle com E.');
    };
    channel.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const ack = parseDeviceControlAck(event.data);
      if (!ack) return;
      if (ack.type === 'torch_state') {
        setTorchOn(ack.enabled);
        setControlFeedback(null);
      } else if (ack.type === 'camera_facing') {
        setControlFeedback(
          ack.facing === 'front' ? 'Câmera frontal ativa' : 'Câmera traseira ativa',
        );
        window.setTimeout(() => setControlFeedback(null), 2000);
      } else if (ack.type === 'control_error') {
        setControlFeedback(`Controle indisponível em E (${ack.code})`);
        window.setTimeout(() => setControlFeedback(null), 3000);
      }
    };
  }, []);

  const cleanupCallMedia = useCallback(() => {
    clearCallTimeout();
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
    setCameraStreamReady(false);
    setCallConnPhase('idle');
    setCallDataChannelState('closed');
    setControlFeedback(null);
    setTorchOn(false);
    setMicMuted(false);
    setCameraMuted(false);
  }, [clearCallTimeout]);

  const cleanupScreenMedia = useCallback(() => {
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
    setLocalScreenStream((prev) => {
      prev?.getTracks().forEach((t) => t.stop());
      return null;
    });
    setRemoteScreenStream(null);
    setScreenStreamReady(false);
    setScreenConnPhase('idle');
  }, [clearScreenTimeout]);

  const cleanupAllMedia = useCallback(() => {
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

  const attachPeerStateMonitoring = useCallback(
    (
      pc: RTCPeerConnection,
      setPhase: (phase: PeerConnPhase) => void,
      onFail: () => void,
    ) => {
      const update = () => {
        const next = describeRtcState(pc.connectionState, pc.iceConnectionState);
        setPhase(next);
        if (next === 'failed') {
          onFail();
        }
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
        'Sem resposta do aparelho E. Confirme se o app E está aberto, conectado e atualizado para aceitar chamadas.',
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

  // Timeout honesto quando H pede transmissão de tela e E não responde
  useEffect(() => {
    clearScreenTimeout();
    if (
      !roomCode ||
      !userUid ||
      !screenSignal ||
      screenSignal.status !== 'ringing' ||
      screenSignal.fromUid !== userUid
    ) {
      return;
    }
    screenTimeoutRef.current = window.setTimeout(() => {
      setScreenError(
        'Sem resposta do aparelho E. Confirme se o app E está aberto e autorizado para compartilhar a tela.',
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
  }, [clearScreenTimeout, cleanupScreenMedia, roomCode, screenSignal, userUid]);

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
            formatSafeFirebaseError(err, 'Falha ao aplicar resposta WebRTC de E.'),
          );
          setCallConnPhase('failed');
        });
    }

    if (callSignal.status === 'ended' || callSignal.status === 'rejected') {
      cleanupCallMedia();
    }
  }, [callSignal, cleanupCallMedia, clearCallTimeout, userUid]);

  // Aplicar SDP answer na transmissão de tela (corrige bug anterior fromUid vs toUid)
  useEffect(() => {
    const pc = screenPcRef.current;
    if (!pc || !screenSignal || !userUid) return;

    if (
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
          setScreenConnPhase('failed');
        });
    }

    if (screenSignal.status === 'ended' || screenSignal.status === 'rejected') {
      cleanupScreenMedia();
    }
  }, [cleanupScreenMedia, clearScreenTimeout, screenSignal, userUid]);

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

    const connectReceiver = async () => {
      setScreenError(null);
      setScreenConnPhase('connecting');
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
      screenPcRef.current = pc;
      screenIceQueueRef.current.clear();

      attachPeerStateMonitoring(pc, setScreenConnPhase, () => {
        setScreenError(
          'Não foi possível estabelecer conexão direta P2P para a tela.',
        );
      });

      const inbound = new MediaStream();
      setRemoteScreenStream(inbound);
      pc.ontrack = (event) => {
        const tracks = event.streams[0]?.getTracks() ?? [event.track];
        tracks.forEach((track) => {
          if (!inbound.getTrackById(track.id)) {
            inbound.addTrack(track);
          }
          track.onended = () => {
            setScreenError('O aparelho E encerrou a transmissão de tela.');
            cleanupScreenMedia();
          };
        });
        if (inbound.getVideoTracks().length > 0) {
          setScreenStreamReady(true);
          onScreenReady?.();
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addIceCandidate(roomCode, 'screen', userUid, event.candidate).catch(
            () => {},
          );
        }
      };

      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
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

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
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
      cleanupScreenMedia();
      setScreenError(
        formatSafeFirebaseError(
          err,
          'Não foi possível conectar à transmissão de tela.',
        ),
      );
    });
  }, [
    attachPeerStateMonitoring,
    cleanupScreenMedia,
    clearScreenTimeout,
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
      setCallError(null);
      setControlFeedback(null);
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

        attachPeerStateMonitoring(pc, setCallConnPhase, () => {
          setCallError(
            'Não foi possível conectar o áudio/vídeo diretamente entre H e E.',
          );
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

      attachPeerStateMonitoring(pc, setCallConnPhase, () => {
        setCallError('Falha na conexão P2P durante a chamada.');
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

  const handleEndCall = useCallback(async () => {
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
    setScreenError(null);
    cleanupScreenMedia();
    try {
      await clearCandidates(roomCode, 'screen').catch(() => {});
      await writeSignal(roomCode, 'screen', {
        type: 'screen_share',
        status: 'ringing',
        fromUid: userUid,
        toUid: peerUid,
        offerSdp: null,
        answerSdp: null,
      });
    } catch (err) {
      setScreenError(
        formatSafeFirebaseError(
          err,
          'Não foi possível enviar pedido de tela para E.',
        ),
      );
    }
  }, [cleanupScreenMedia, peerUid, roomCode, userUid]);

  const handleStartLocalScreen = useCallback(async () => {
    if (!roomCode || !userUid || !peerUid) return;
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError(
        'Este WebView Android não permite captura de tela pela web. A transmissão real sai do app E (MediaProjection nativo).',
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

      attachPeerStateMonitoring(pc, setScreenConnPhase, () => {
        setScreenError('Falha na conexão P2P durante transmissão de tela.');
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
    await writeSignal(roomCode, 'screen', {
      ...screenSignal,
      status: 'rejected',
      offerSdp: null,
      answerSdp: null,
    }).catch(() => {});
    cleanupScreenMedia();
  }, [cleanupScreenMedia, roomCode, screenSignal]);

  const handleStopScreen = useCallback(async () => {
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
  const sendDeviceControl = useCallback((payload: DeviceControlPayload): boolean => {
    const channel = callDataChannelRef.current;
    if (!channel || channel.readyState !== 'open') {
      setControlFeedback('Canal de controle ainda não está aberto com E.');
      return false;
    }
    try {
      channel.send(JSON.stringify(payload));
      return true;
    } catch {
      setControlFeedback('Não foi possível enviar o comando para E.');
      return false;
    }
  }, []);

  const handleToggleTorch = useCallback(() => {
    const next = !torchOn;
    if (sendDeviceControl({ type: 'torch', enabled: next })) {
      setTorchOn(next);
      setControlFeedback(next ? 'Solicitando lanterna…' : 'Desligando lanterna…');
      window.setTimeout(() => setControlFeedback(null), 1500);
    }
  }, [sendDeviceControl, torchOn]);

  const handleSwitchCamera = useCallback(() => {
    if (sendDeviceControl({ type: 'switch_camera' })) {
      setControlFeedback('Alternando câmera…');
      window.setTimeout(() => setControlFeedback(null), 1500);
    }
  }, [sendDeviceControl]);

  return {
    hasTurnServer,
    localCallStream,
    remoteCallStream,
    cameraStreamReady,
    callConnPhase,
    callDataChannelState,
    controlFeedback,
    callDurationSec,
    torchOn,
    micMuted,
    cameraMuted,
    callError,
    localScreenStream,
    remoteScreenStream,
    screenStreamReady,
    screenConnPhase,
    screenError,
    handleStartCall,
    handleAcceptCall,
    handleRejectCall,
    handleEndCall,
    handleToggleMic,
    handleToggleCamera,
    handleRequestScreen,
    handleStartLocalScreen,
    handleRejectScreen,
    handleStopScreen,
    handleToggleTorch,
    handleSwitchCamera,
    cleanupAllMedia,
  };
}
