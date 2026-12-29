import { useCallback, useEffect, useRef, useState } from 'react';
import { formatSafeFirebaseError } from '../lib/firebase';
import { isNativeAndroid, sendNativeYouTubePlayerCommand } from '../lib/heNativeBridge';
import {
  MAX_ACTION_SEQ,
  YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE,
  YOUTUBE_AUTH_EXPIRED_MESSAGE,
  extractYouTubeListId,
  extractYouTubeListIndex,
  YOUTUBE_AUTH_PROMPT_TEXT,
  YOUTUBE_AUTH_TIMEOUT_MS,
  YOUTUBE_PREFERRED_QUALITY,
  YOUTUBE_READY_TIMEOUT_MS,
  YOUTUBE_SYNC_INTERVAL_MS,
  decideRemotePlaybackCommand,
  evaluateIncomingYouTubeSignal,
  generateUniqueYouTubeId,
  resolveHandshakeStartPositionSec,
  shouldExpireYouTubeAuth,
  shouldTimeoutPreparing,
  type YouTubeSelectedVideo,
  type YouTubeSignalDoc,
  type YouTubeSignalStatus,
  type YouTubeUiPhase,
} from '../lib/youtubeHelpers';
import {
  YouTubeActionSeqExhaustedError,
  subscribeYouTubeSignal,
  writeYouTubeSignal,
  type WriteYouTubeSignalResult,
} from '../services/youtubeService';

export interface YouTubeRemoteCommand {
  kind: 'none' | 'play' | 'pause' | 'seek' | 'stop';
  positionSec: number;
  refTimeMs: number;
  seq: number;
  id: number;
}

interface UseYouTubeSessionParams {
  roomCode: string | null;
  userUid: string | null;
  peerUid: string | null;
  isPaired: boolean;
  isLocalOnline: boolean;
  onForceDisableNativePip?: (youtubeActive: boolean) => void;
}

export function useYouTubeSession({
  roomCode,
  userUid,
  peerUid,
  isPaired,
  isLocalOnline,
  onForceDisableNativePip,
}: UseYouTubeSessionParams) {
  const [browserOpen, setBrowserOpen] = useState(false);
  const [phase, setPhase] = useState<YouTubeUiPhase>('idle');
  const [pendingSwitchPhase, setPendingSwitchPhase] = useState<YouTubeUiPhase>('idle');
  const [pendingSwitchExpiresAtMs, setPendingSwitchExpiresAtMs] = useState<number | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<YouTubeSelectedVideo | null>(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [authSecondsLeft, setAuthSecondsLeft] = useState(0);
  const [authExpiresAtMs, setAuthExpiresAtMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [connectionWarning, setConnectionWarning] = useState<string | null>(null);
  const [incomingAuthSignal, setIncomingAuthSignal] = useState<YouTubeSignalDoc | null>(null);
  const [remoteCommand, setRemoteCommand] = useState<YouTubeRemoteCommand | null>(null);

  const [hReady, setHReady] = useState(false);
  const [eReady, setEReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentPositionSec, setCurrentPositionSec] = useState(0);
  const [actualQuality, setActualQuality] = useState<string>('auto');

  const requestIdRef = useRef<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const actionSeqRef = useRef<number>(0);
  const lastAppliedSeqRef = useRef<number>(-1);
  const lastAppliedKeyRef = useRef<string | null>(null);
  const expiresAtMsRef = useRef<number | null>(null);
  const localPositionRef = useRef<number>(0);
  const localPlayingRef = useRef<boolean>(false);
  const hReadyRef = useRef<boolean>(false);
  const eReadyRef = useRef<boolean>(false);
  const phaseRef = useRef<YouTubeUiPhase>('idle');
  const selectedVideoRef = useRef<YouTubeSelectedVideo | null>(null);
  const remoteCmdCounterRef = useRef<number>(0);
  const startedPlaybackOnceRef = useRef<boolean>(false);
  const endingInFlightRef = useRef<boolean>(false);
  const preparingStartedAtMsRef = useRef<number | null>(null);
  const lastLocalUserPauseAtMsRef = useRef<number>(0);
  const lastLocalSeekAtMsRef = useRef<number>(0);
  const latestIncomingSignalRef = useRef<YouTubeSignalDoc | null>(null);
  const incomingAuthSignalRef = useRef<YouTubeSignalDoc | null>(null);
  const lastPushErrorRef = useRef<string | null>(null);
  const pendingSwitchRef = useRef<{
    requestId: string;
    video: YouTubeSelectedVideo;
    expiresAtMs: number;
  } | null>(null);
  const pendingSwitchPhaseRef = useRef<YouTubeUiPhase>('idle');
  pendingSwitchPhaseRef.current = pendingSwitchPhase;

  phaseRef.current = phase;
  selectedVideoRef.current = selectedVideo;
  hReadyRef.current = hReady;
  eReadyRef.current = eReady;
  localPlayingRef.current = isPlaying;
  incomingAuthSignalRef.current = incomingAuthSignal;

  const isSessionOverlayVisible =
    phase !== 'idle' && phase !== 'ended';

  // Garante desativação estrita do PiP nativo do Android sempre que o YouTube estiver aberto ou em sessão
  useEffect(() => {
    const youtubeActive = browserOpen || isSessionOverlayVisible;
    onForceDisableNativePip?.(youtubeActive);
  }, [browserOpen, isSessionOverlayVisible, onForceDisableNativePip]);

  // Atualiza aviso de conexão sem jamais interpretar offline como autorização
  useEffect(() => {
    if (!isLocalOnline && isSessionOverlayVisible) {
      setConnectionWarning('Sem conexão com a internet. Sincronização pausada.');
      if (phaseRef.current === 'playing' || phaseRef.current === 'paused') {
        setPhase('syncing');
      }
    } else if (isLocalOnline) {
      setConnectionWarning(null);
      if (phaseRef.current === 'syncing') {
        setPhase(localPlayingRef.current ? 'playing' : 'paused');
      }
    }
  }, [isLocalOnline, isSessionOverlayVisible]);

  const resetLocalState = useCallback((nextPhase: YouTubeUiPhase = 'idle') => {
    requestIdRef.current = null;
    sessionIdRef.current = null;
    expiresAtMsRef.current = null;
    lastAppliedSeqRef.current = -1;
    lastAppliedKeyRef.current = null;
    startedPlaybackOnceRef.current = false;
    endingInFlightRef.current = false;
    preparingStartedAtMsRef.current = null;
    lastLocalUserPauseAtMsRef.current = 0;
    lastLocalSeekAtMsRef.current = 0;
    hReadyRef.current = false;
    eReadyRef.current = false;
    localPlayingRef.current = false;
    localPositionRef.current = 0;

    setHReady(false);
    setEReady(false);
    setIsPlaying(false);
    setCurrentPositionSec(0);
    setAuthSecondsLeft(0);
    setAuthExpiresAtMs(null);
    setIsMinimized(false);
    setActualQuality('auto');
    setConnectionWarning(null);
    pendingSwitchRef.current = null;
    setPendingSwitchPhase('idle');
    setPendingSwitchExpiresAtMs(null);
    setIncomingAuthSignal(null);
    setPhase(nextPhase);
    if (nextPhase === 'idle' || nextPhase === 'ended') {
      setSelectedVideo(null);
      setErrorMessage(null);
      setRemoteCommand(null);
    }
  }, []);

  const pushSignal = useCallback(
    async (
      status: YouTubeSignalStatus,
      overrides?: Partial<{
        fromUid: string;
        toUid: string;
        requestId: string;
        sessionId: string | null;
        videoId: string | null;
        videoUrl: string | null;
        videoTitle: string | null;
        promptText: string | null;
        positionSec: number;
        playbackRate: number;
        hReady: boolean;
        eReady: boolean;
        hPlaying: boolean;
        ePlaying: boolean;
        errorCode: string | null;
        errorMessage: string | null;
        expiresAtMs: number | null;
      }>,
    ): Promise<WriteYouTubeSignalResult | null> => {
      lastPushErrorRef.current = null;
      if (!roomCode || !userUid || !peerUid) {
        const msg = 'Sala não pareada ou sessão Google indisponível.';
        lastPushErrorRef.current = msg;
        return null;
      }
      const reqId = overrides?.requestId ?? requestIdRef.current;
      if (!reqId) {
        const msg = 'Identificador da solicitação do YouTube ausente.';
        lastPushErrorRef.current = msg;
        return null;
      }

      const isNewAuthRequest = status === 'waiting_auth';
      if (!isNewAuthRequest && actionSeqRef.current >= MAX_ACTION_SEQ) {
        lastPushErrorRef.current = YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE;
        setErrorMessage(YOUTUBE_ACTION_SEQ_EXHAUSTED_MESSAGE);
        setPhase('error');
        return null;
      }

      const nextSeq =
        isNewAuthRequest && actionSeqRef.current >= MAX_ACTION_SEQ
          ? 1
          : actionSeqRef.current + 1;
      const video = selectedVideoRef.current;
      try {
        const result = await writeYouTubeSignal(roomCode, {
          type: 'youtube_sync',
          status,
          fromUid: overrides?.fromUid ?? userUid,
          toUid: overrides?.toUid ?? peerUid,
          originUid: userUid,
          requestId: reqId,
          sessionId: overrides?.sessionId !== undefined ? overrides.sessionId : sessionIdRef.current,
          actionSeq: nextSeq,
          videoId: overrides?.videoId !== undefined ? overrides.videoId : video?.videoId ?? null,
          videoUrl: overrides?.videoUrl !== undefined ? overrides.videoUrl : video?.videoUrl ?? null,
          videoTitle:
            overrides?.videoTitle !== undefined ? overrides.videoTitle : video?.title ?? null,
          promptText:
            overrides?.promptText !== undefined ? overrides.promptText : YOUTUBE_AUTH_PROMPT_TEXT,
          positionSec: Math.max(
            0,
            overrides?.positionSec !== undefined
              ? overrides.positionSec
              : localPositionRef.current,
          ),
          playbackRate: overrides?.playbackRate ?? 1,
          preferredQuality: YOUTUBE_PREFERRED_QUALITY,
          hReady: overrides?.hReady !== undefined ? overrides.hReady : hReadyRef.current,
          eReady: overrides?.eReady !== undefined ? overrides.eReady : eReadyRef.current,
          hPlaying: overrides?.hPlaying !== undefined ? overrides.hPlaying : localPlayingRef.current,
          ePlaying:
            overrides?.ePlaying !== undefined
              ? overrides.ePlaying
              : Boolean(latestIncomingSignalRef.current?.requestId === reqId && latestIncomingSignalRef.current?.ePlaying),
          errorCode: overrides?.errorCode ?? null,
          errorMessage: overrides?.errorMessage ?? null,
          expiresAtMs:
            overrides?.expiresAtMs !== undefined ? overrides.expiresAtMs : expiresAtMsRef.current,
          refTimeMs: Date.now(),
        });

        // Sincroniza o contador local com o effectiveSeq retornado pela transação Firestore
        // (permite reinício controlado para 1 apenas quando nova sessão recupera de MAX_ACTION_SEQ)
        if (result.resetForNewSession) {
          actionSeqRef.current = result.effectiveSeq;
          lastAppliedSeqRef.current = -1;
          lastAppliedKeyRef.current = null;
        } else {
          actionSeqRef.current = Math.max(actionSeqRef.current, result.effectiveSeq);
        }

        if (
          reqId === requestIdRef.current &&
          (status === 'authorized' ||
            status === 'preparing' ||
            status === 'playing' ||
            status === 'paused' ||
            status === 'syncing' ||
            status === 'minimized')
        ) {
          if (result.merged.hReady && !hReadyRef.current) {
            hReadyRef.current = true;
            setHReady(true);
          }
          if (result.merged.eReady && !eReadyRef.current) {
            eReadyRef.current = true;
            setEReady(true);
          }
          if (result.merged.sessionId && !sessionIdRef.current) {
            sessionIdRef.current = result.merged.sessionId;
          }
        }

        lastPushErrorRef.current = null;
        return result;
      } catch (err) {
        if (err instanceof YouTubeActionSeqExhaustedError) {
          lastPushErrorRef.current = err.message;
          setErrorMessage(err.message);
          setPhase('error');
          return null;
        }
        if (status === 'waiting_auth') {
          const safeErr = formatSafeFirebaseError(
            err,
            'Não foi possível enviar a solicitação ao E.',
          );
          lastPushErrorRef.current = safeErr;
          setConnectionWarning(safeErr);
        } else {
          lastPushErrorRef.current = null;
          setConnectionWarning(null);
        }
        return null;
      }
    },
    [peerUid, roomCode, userUid],
  );

  // Envia solicitação de autorização com ID único e prazo estrito de 30s
  const requestVideoAuthorization = useCallback(
    async (video: YouTubeSelectedVideo) => {
      if (!isPaired || !roomCode || !userUid || !peerUid) {
        setSelectedVideo(video);
        setErrorMessage('Pareie o dispositivo E na tela principal antes de assistir junto.');
        setPhase('error');
        setBrowserOpen(false);
        return;
      }
      if (!isLocalOnline) {
        setSelectedVideo(video);
        setErrorMessage('Sem conexão com a internet para solicitar autorização ao E.');
        setPhase('error');
        setBrowserOpen(false);
        return;
      }

      const newRequestId = generateUniqueYouTubeId('yt_req');
      const expiresAtMs = Date.now() + YOUTUBE_AUTH_TIMEOUT_MS;

      // Se já existe um vídeo reproduzindo/minimizado no visor, envia a nova solicitação
      // sem derrubar nem pausar o vídeo atual até o E confirmar.
      const hasActivePlayback =
        Boolean(selectedVideoRef.current) &&
        (phaseRef.current === 'authorized' ||
          phaseRef.current === 'preparing' ||
          phaseRef.current === 'playing' ||
          phaseRef.current === 'paused' ||
          phaseRef.current === 'syncing' ||
          phaseRef.current === 'minimized');

      if (hasActivePlayback) {
        pendingSwitchRef.current = {
          requestId: newRequestId,
          video,
          expiresAtMs,
        };
        setPendingSwitchExpiresAtMs(expiresAtMs);
        setPendingSwitchPhase('waiting_auth');

        const sentSwitch = await pushSignal('waiting_auth', {
          requestId: newRequestId,
          sessionId: null,
          videoId: video.videoId,
          videoUrl: video.videoUrl,
          videoTitle: video.title,
          promptText: YOUTUBE_AUTH_PROMPT_TEXT,
          positionSec: 0,
          hReady: false,
          eReady: false,
          hPlaying: false,
          ePlaying: false,
          expiresAtMs,
        });

        if (!sentSwitch && pendingSwitchRef.current?.requestId === newRequestId) {
          setPendingSwitchExpiresAtMs(null);
          setPendingSwitchPhase('error');
        }
        return;
      }

      requestIdRef.current = newRequestId;
      sessionIdRef.current = null;
      expiresAtMsRef.current = expiresAtMs;
      lastAppliedSeqRef.current = -1;
      lastAppliedKeyRef.current = null;
      startedPlaybackOnceRef.current = false;
      endingInFlightRef.current = false;
      preparingStartedAtMsRef.current = null;
      lastLocalUserPauseAtMsRef.current = 0;
      lastLocalSeekAtMsRef.current = 0;
      hReadyRef.current = false;
      eReadyRef.current = false;
      localPlayingRef.current = false;
      localPositionRef.current = 0;

      setHReady(false);
      setEReady(false);
      setIsPlaying(false);
      setCurrentPositionSec(0);
      setIsMinimized(false);
      setErrorMessage(null);
      setConnectionWarning(null);
      setSelectedVideo(video);
      setAuthExpiresAtMs(expiresAtMs);
      setAuthSecondsLeft(Math.ceil(YOUTUBE_AUTH_TIMEOUT_MS / 1000));
      setPhase('waiting_auth');

      const sent = await pushSignal('waiting_auth', {
        requestId: newRequestId,
        sessionId: null,
        videoId: video.videoId,
        videoUrl: video.videoUrl,
        videoTitle: video.title,
        promptText: YOUTUBE_AUTH_PROMPT_TEXT,
        positionSec: 0,
        hReady: false,
        eReady: false,
        hPlaying: false,
        ePlaying: false,
        expiresAtMs,
      });

      if (!sent) {
        setPhase('error');
        setErrorMessage(
          lastPushErrorRef.current ||
            'Não foi possível enviar a solicitação ao E.',
        );
      }
    },
    [isLocalOnline, isPaired, peerUid, pushSignal, roomCode, userUid],
  );

  const retryAuthorization = useCallback(async () => {
    if (pendingSwitchRef.current) {
      const targetVideo = pendingSwitchRef.current.video;
      await requestVideoAuthorization(targetVideo);
      return;
    }
    const video = selectedVideoRef.current;
    if (!video) {
      resetLocalState('idle');
      return;
    }
    await requestVideoAuthorization(video);
  }, [requestVideoAuthorization, resetLocalState]);

  // Timer estrito de 30 segundos para expirar autorização se E não responder
  useEffect(() => {
    if (phase !== 'waiting_auth') {
      setAuthSecondsLeft(0);
      setAuthExpiresAtMs(null);
      return;
    }

    const tick = () => {
      const expiresAt = expiresAtMsRef.current;
      if (expiresAt === null) return;
      const now = Date.now();
      const remainingSec = Math.max(0, Math.ceil((expiresAt - now) / 1000));
      setAuthSecondsLeft(remainingSec);

      if (
        shouldExpireYouTubeAuth({
          status: 'waiting_auth',
          expiresAtMs: expiresAt,
          nowMs: now,
        })
      ) {
        const expiredReqId = requestIdRef.current;
        expiresAtMsRef.current = null;
        setAuthExpiresAtMs(null);
        setPhase('expired');
        setErrorMessage(YOUTUBE_AUTH_EXPIRED_MESSAGE);
        if (expiredReqId) {
          void pushSignal('expired', {
            requestId: expiredReqId,
            errorCode: 'auth_timeout',
            errorMessage: YOUTUBE_AUTH_EXPIRED_MESSAGE,
            expiresAtMs: null,
          });
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [phase, pushSignal]);

  // Timer de 30s para troca de vídeo solicitada enquanto outro vídeo continua tocando no visor
  useEffect(() => {
    if (pendingSwitchPhase !== 'waiting_auth') return;
    const tick = () => {
      const sw = pendingSwitchRef.current;
      if (!sw) return;
      if (
        shouldExpireYouTubeAuth({
          status: 'waiting_auth',
          expiresAtMs: sw.expiresAtMs,
          nowMs: Date.now(),
        })
      ) {
        setPendingSwitchExpiresAtMs(null);
        setPendingSwitchPhase('expired');
        void pushSignal('expired', {
          requestId: sw.requestId,
          videoId: sw.video.videoId,
          videoUrl: sw.video.videoUrl,
          videoTitle: sw.video.title,
          errorCode: 'auth_timeout',
          errorMessage: YOUTUBE_AUTH_EXPIRED_MESSAGE,
          expiresAtMs: null,
        });
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [pendingSwitchPhase, pushSignal]);

  // Timeout controlado para PREPARING caso E não conclua o handshake
  useEffect(() => {
    if (phase !== 'preparing') {
      preparingStartedAtMsRef.current = null;
      return;
    }
    if (preparingStartedAtMsRef.current === null) {
      preparingStartedAtMsRef.current = Date.now();
    }
    const timer = window.setInterval(() => {
      if (
        shouldTimeoutPreparing({
          phase: phaseRef.current,
          preparingStartedAtMs: preparingStartedAtMsRef.current,
          nowMs: Date.now(),
          timeoutMs: YOUTUBE_READY_TIMEOUT_MS,
        })
      ) {
        // Timeout no lado H nunca fecha o vídeo nem encerra o app: apenas avisa e mantém o player ativo
        preparingStartedAtMsRef.current = null;
        setConnectionWarning(
          'Aguardando resposta do dispositivo E — o vídeo permanece aberto.',
        );
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [phase, pushSignal]);

  // Assina o canal dedicado rooms/{roomCode}/signals/youtube
  useEffect(() => {
    if (!isPaired || !roomCode || !userUid) {
      return;
    }
    return subscribeYouTubeSignal(
      roomCode,
      (signal) => {
        latestIncomingSignalRef.current = signal;
        if (!signal) return;

        // Resposta à troca de vídeo solicitada enquanto outro vídeo segue tocando no visor
        const sw = pendingSwitchRef.current;
        if (sw && signal.requestId === sw.requestId) {
          if (signal.originUid === userUid) {
            return;
          }
          if (signal.status === 'rejected') {
            setPendingSwitchExpiresAtMs(null);
            setPendingSwitchPhase('rejected');
            return;
          }
          if (signal.status === 'expired') {
            if (pendingSwitchPhaseRef.current === 'waiting_auth') {
              setPendingSwitchExpiresAtMs(null);
              setPendingSwitchPhase('expired');
            }
            return;
          }
          if (signal.status === 'error') {
            setPendingSwitchExpiresAtMs(null);
            setPendingSwitchPhase('error');
            return;
          }
          if (signal.status === 'authorized') {
            const nextSessionId = signal.sessionId || generateUniqueYouTubeId('yt_ses');
            const nextVideo = sw.video;
            pendingSwitchRef.current = null;
            setPendingSwitchExpiresAtMs(null);
            setPendingSwitchPhase('idle');

            requestIdRef.current = sw.requestId;
            sessionIdRef.current = nextSessionId;
            expiresAtMsRef.current = null;
            lastAppliedSeqRef.current = typeof signal.actionSeq === 'number' ? signal.actionSeq : -1;
            lastAppliedKeyRef.current = `${signal.requestId}:${signal.status}:${signal.actionSeq}`;
            startedPlaybackOnceRef.current = false;
            endingInFlightRef.current = false;
            preparingStartedAtMsRef.current = null;
            lastLocalUserPauseAtMsRef.current = 0;
            lastLocalSeekAtMsRef.current = 0;
            hReadyRef.current = false;
            eReadyRef.current = Boolean(signal.eReady);
            localPlayingRef.current = false;
            localPositionRef.current = 0;

            setHReady(false);
            setEReady(Boolean(signal.eReady));
            setIsPlaying(false);
            setCurrentPositionSec(0);
            setAuthExpiresAtMs(null);
            setErrorMessage(null);
            setConnectionWarning(null);
            setRemoteCommand(null);
            setSelectedVideo(nextVideo);
            setIsMinimized(false);
            setBrowserOpen(false);
            setPhase('authorized');
            window.setTimeout(() => {
              if (sessionIdRef.current === nextSessionId && phaseRef.current === 'authorized') {
                setPhase('preparing');
                void pushSignal('preparing', {
                  requestId: sw.requestId,
                  sessionId: nextSessionId,
                  videoId: nextVideo.videoId,
                  videoUrl: nextVideo.videoUrl,
                  videoTitle: nextVideo.title,
                  hReady: hReadyRef.current,
                  eReady: eReadyRef.current,
                  positionSec: 0,
                  expiresAtMs: null,
                });
              }
            }, 250);
            return;
          }
          return;
        }

        // Ignora sinais antigos de erro ou encerramento ao iniciar o app sem sessão ativa
        if (phaseRef.current === 'idle' && !requestIdRef.current) {
          if (['error', 'rejected', 'expired', 'ending', 'ended'].includes(signal.status)) {
            return;
          }
        }

        const evaluation = evaluateIncomingYouTubeSignal({
          signal,
          myUid: userUid,
          activeRequestId: requestIdRef.current,
          activeSessionId: sessionIdRef.current,
          lastAppliedSeq: lastAppliedSeqRef.current,
          lastAppliedKey: lastAppliedKeyRef.current,
        });

        if (evaluation.action === 'ignore_self') return;
        if (evaluation.action === 'ignore_duplicate') return;
        if (evaluation.action === 'ignore_stale_id') return;

        lastAppliedKeyRef.current = evaluation.dedupeKey;
        if (typeof signal.actionSeq === 'number') {
          lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, signal.actionSeq);
        }

        // Caso este dispositivo receba uma solicitação (lado E / teste simétrico)
        if (evaluation.action === 'incoming_auth_request') {
          const isAlreadyExpired =
            typeof signal.expiresAtMs === 'number' && Date.now() >= signal.expiresAtMs;
          if (isAlreadyExpired) {
            return;
          }
          setIncomingAuthSignal(signal);
          return;
        }

        // Limpa prompt recebido se o remetente encerrou/expirou
        const currentIncomingPrompt = incomingAuthSignalRef.current;
        if (
          currentIncomingPrompt &&
          currentIncomingPrompt.requestId === signal.requestId &&
          (signal.status === 'ended' || signal.status === 'ending' || signal.status === 'expired')
        ) {
          setIncomingAuthSignal(null);
        }

        // 1. E recusou a solicitação
        if (signal.status === 'rejected') {
          setAuthExpiresAtMs(null);
          expiresAtMsRef.current = null;
          setErrorMessage('O dispositivo E recusou assistir ao vídeo agora.');
          setPhase('rejected');
          return;
        }

        // 2. Expiração reportada (nunca fecha um vídeo que já foi autorizado/iniciado)
        if (signal.status === 'expired') {
          if (phaseRef.current !== 'waiting_auth' && phaseRef.current !== 'idle') {
            return;
          }
          expiresAtMsRef.current = null;
          setAuthExpiresAtMs(null);
          setErrorMessage(YOUTUBE_AUTH_EXPIRED_MESSAGE);
          setPhase('expired');
          return;
        }

        // 3. Encerramento bidirecional vindo do E
        if (signal.status === 'ending' || signal.status === 'ended') {
          if (endingInFlightRef.current) {
            resetLocalState('ended');
            return;
          }
          setRemoteCommand({
            kind: 'stop',
            positionSec: 0,
            refTimeMs: Date.now(),
            seq: signal.actionSeq,
            id: ++remoteCmdCounterRef.current,
          });
          setPhase('ending');
          window.setTimeout(() => {
            resetLocalState('ended');
          }, 120);
          return;
        }

        // 4. Erro reportado pelo E (se for Timeout durante o vídeo, não fecha o vídeo no H)
        if (signal.status === 'error') {
          const errCode = (signal.errorCode || '').toLowerCase();
          const errMsg = signal.errorMessage || '';
          const isTimeoutErr =
            errCode.includes('timeout') ||
            /timeout|tempo esgotado/i.test(errMsg);
          const hasActiveVideo =
            Boolean(selectedVideoRef.current) &&
            (startedPlaybackOnceRef.current ||
              phaseRef.current === 'authorized' ||
              phaseRef.current === 'preparing' ||
              phaseRef.current === 'playing' ||
              phaseRef.current === 'paused' ||
              phaseRef.current === 'syncing');
          if (isTimeoutErr && hasActiveVideo) {
            setConnectionWarning(
              errMsg || 'Tempo limite de conexão atingido — o vídeo permanece aberto.',
            );
            return;
          }
          setErrorMessage(
            errMsg || 'Ocorreu um erro de reprodução no dispositivo E.',
          );
          setPhase('error');
          return;
        }

        // 5. E aceitou ("Sim"): H inicia preparação coordenada dos dois players
        if (signal.status === 'authorized') {
          expiresAtMsRef.current = null;
          setAuthExpiresAtMs(null);
          setBrowserOpen(false);
          setErrorMessage(null);
          const nextSessionId = signal.sessionId || sessionIdRef.current || generateUniqueYouTubeId('yt_ses');
          sessionIdRef.current = nextSessionId;
          if (!selectedVideoRef.current && signal.videoId && signal.videoUrl) {
            setSelectedVideo({
              videoId: signal.videoId,
              videoUrl: signal.videoUrl,
              title: signal.videoTitle ?? null,
              listId: extractYouTubeListId(signal.videoUrl) ?? undefined,
              listIndex: extractYouTubeListIndex(signal.videoUrl) ?? undefined,
            });
          }
          setPhase('authorized');
          window.setTimeout(() => {
            if (sessionIdRef.current === nextSessionId && phaseRef.current === 'authorized') {
              setPhase('preparing');
              void pushSignal('preparing', {
                sessionId: nextSessionId,
                hReady: hReadyRef.current,
                eReady: Boolean(signal.eReady),
                positionSec: 0,
                expiresAtMs: null,
              });
            }
          }, 250);
          return;
        }

        // 6. Atualização de prontidão preservando flags já verdadeiras durante a mesma sessão
        if (signal.eReady === true && !eReadyRef.current) {
          eReadyRef.current = true;
          setEReady(true);
        }
        if (signal.hReady === true && !hReadyRef.current) {
          hReadyRef.current = true;
          setHReady(true);
        }

        if (signal.status === 'preparing') {
          if (hReadyRef.current && eReadyRef.current && !startedPlaybackOnceRef.current) {
            const startPos = resolveHandshakeStartPositionSec({
              existingPositionSec: signal.positionSec,
              existingRefTimeMs: signal.refTimeMs,
              existingPlaybackRate: signal.playbackRate,
              peerAlreadyPlaying: Boolean(signal.ePlaying),
              nowMs: Date.now(),
            });
            startedPlaybackOnceRef.current = true;
            preparingStartedAtMsRef.current = null;
            localPlayingRef.current = true;
            localPositionRef.current = startPos;
            setIsPlaying(true);
            setCurrentPositionSec(startPos);
            setPhase('playing');
            const now = Date.now();
            setRemoteCommand({
              kind: 'play',
              positionSec: startPos,
              refTimeMs: now,
              seq: signal.actionSeq,
              id: ++remoteCmdCounterRef.current,
            });
            void pushSignal('playing', {
              hReady: true,
              eReady: true,
              hPlaying: true,
              ePlaying: true,
              positionSec: startPos,
            });
          } else if (phaseRef.current !== 'playing' && phaseRef.current !== 'paused') {
            if (preparingStartedAtMsRef.current === null) {
              preparingStartedAtMsRef.current = Date.now();
            }
            setPhase('preparing');
          }
          return;
        }

        // 7. Sincronização de reprodução / pausa / heartbeat (sem reexecutar PLAY em heartbeat ou sobre pausa local)
        if (signal.status === 'playing' || signal.status === 'paused' || signal.status === 'syncing') {
          const decision = decideRemotePlaybackCommand({
            status: signal.status,
            signalPositionSec: signal.positionSec,
            signalRefTimeMs: signal.refTimeMs,
            signalPlaybackRate: signal.playbackRate,
            signalPeerPlaying: Boolean(signal.ePlaying),
            localPositionSec: localPositionRef.current,
            localIsPlaying: localPlayingRef.current,
            lastLocalUserPauseAtMs: lastLocalUserPauseAtMsRef.current,
            lastLocalSeekAtMs: lastLocalSeekAtMsRef.current,
            nowMs: Date.now(),
          });

          if (decision.ignoredStaleOverLocalPause) {
            return;
          }

          // Mantém o ID da faixa sincronizado dentro da mesma playlist caso o E avance/volte na playlist do H
          const curVideoForTrack = selectedVideoRef.current;
          if (
            startedPlaybackOnceRef.current &&
            curVideoForTrack?.listId &&
            signal.videoId &&
            /^[A-Za-z0-9_-]{11}$/.test(signal.videoId) &&
            signal.videoId !== curVideoForTrack.videoId &&
            signal.originUid !== userUid
          ) {
            const nextUrl = `https://www.youtube.com/watch?v=${signal.videoId}&list=${curVideoForTrack.listId}`;
            selectedVideoRef.current = {
              ...curVideoForTrack,
              videoId: signal.videoId,
              videoUrl: nextUrl,
              title: signal.videoTitle ?? curVideoForTrack.title,
            };
            if (isNativeAndroid()) {
              void sendNativeYouTubePlayerCommand({ kind: 'switch', videoId: signal.videoId });
            }
          }

          if (decision.kind === 'pause') {
            localPlayingRef.current = false;
            localPositionRef.current = decision.targetPositionSec;
            setIsPlaying(false);
            setCurrentPositionSec(decision.targetPositionSec);
            setPhase('paused');
            setRemoteCommand({
              kind: 'pause',
              positionSec: decision.targetPositionSec,
              refTimeMs: signal.refTimeMs,
              seq: signal.actionSeq,
              id: ++remoteCmdCounterRef.current,
            });
          } else if (decision.kind === 'play') {
            startedPlaybackOnceRef.current = true;
            preparingStartedAtMsRef.current = null;
            localPlayingRef.current = true;
            localPositionRef.current = decision.targetPositionSec;
            phaseRef.current = 'playing';
            setIsPlaying(true);
            setCurrentPositionSec(decision.targetPositionSec);
            setPhase('playing');
            setRemoteCommand({
              kind: 'play',
              positionSec: decision.targetPositionSec,
              refTimeMs: signal.refTimeMs,
              seq: signal.actionSeq,
              id: ++remoteCmdCounterRef.current,
            });
          } else if (decision.kind === 'seek') {
            // Apenas corrige posição (drift > 1.5s), preservando estado play/pause atual
            localPositionRef.current = decision.targetPositionSec;
            setCurrentPositionSec(decision.targetPositionSec);
            setRemoteCommand({
              kind: 'seek',
              positionSec: decision.targetPositionSec,
              refTimeMs: signal.refTimeMs,
              seq: signal.actionSeq,
              id: ++remoteCmdCounterRef.current,
            });
          }
        }
      },
      (err) => {
        setConnectionWarning(
          formatSafeFirebaseError(err, 'Erro de comunicação no canal do YouTube.'),
        );
      },
    );
  }, [isPaired, pushSignal, resetLocalState, roomCode, userUid]);

  // Coordena início preservando eReady via transação e compensando posição se E já estiver tocando
  const reportPlayerReady = useCallback(async () => {
    hReadyRef.current = true;
    setHReady(true);
    if (!sessionIdRef.current) return;

    const latest = latestIncomingSignalRef.current;
    const sameReq = Boolean(latest && latest.requestId === requestIdRef.current);
    const knownEReady = Boolean(eReadyRef.current || (sameReq && latest?.eReady));
    if (knownEReady) {
      eReadyRef.current = true;
      setEReady(true);
    }

    const startPos = sameReq && latest
      ? resolveHandshakeStartPositionSec({
          existingPositionSec: latest.positionSec,
          existingRefTimeMs: latest.refTimeMs,
          existingPlaybackRate: latest.playbackRate,
          peerAlreadyPlaying: Boolean(latest.ePlaying),
          nowMs: Date.now(),
        })
      : localPositionRef.current;

    if (knownEReady && !startedPlaybackOnceRef.current) {
      startedPlaybackOnceRef.current = true;
      preparingStartedAtMsRef.current = null;
      localPlayingRef.current = true;
      localPositionRef.current = startPos;
      phaseRef.current = 'playing';
      setIsPlaying(true);
      setCurrentPositionSec(startPos);
      setPhase('playing');
      setRemoteCommand({
        kind: 'play',
        positionSec: startPos,
        refTimeMs: Date.now(),
        seq: actionSeqRef.current + 1,
        id: ++remoteCmdCounterRef.current,
      });
      await pushSignal('playing', {
        hReady: true,
        eReady: true,
        hPlaying: true,
        ePlaying: true,
        positionSec: startPos,
      });
      return;
    }

    if (preparingStartedAtMsRef.current === null) {
      preparingStartedAtMsRef.current = Date.now();
    }
    phaseRef.current = 'preparing';
    setPhase('preparing');
    const txRes = await pushSignal('preparing', {
      hReady: true,
      eReady: knownEReady,
      hPlaying: false,
      positionSec: startPos,
    });

    // Se a transação revelou que E confirmou eReady exatamente em paralelo, inicia reprodução agora
    if (
      txRes &&
      txRes.merged.hReady &&
      txRes.merged.eReady &&
      !startedPlaybackOnceRef.current
    ) {
      startedPlaybackOnceRef.current = true;
      preparingStartedAtMsRef.current = null;
      localPlayingRef.current = true;
      localPositionRef.current = startPos;
      phaseRef.current = 'playing';
      setIsPlaying(true);
      setCurrentPositionSec(startPos);
      setPhase('playing');
      setRemoteCommand({
        kind: 'play',
        positionSec: startPos,
        refTimeMs: Date.now(),
        seq: txRes.effectiveSeq,
        id: ++remoteCmdCounterRef.current,
      });
      await pushSignal('playing', {
        hReady: true,
        eReady: true,
        hPlaying: true,
        ePlaying: true,
        positionSec: startPos,
      });
    }
  }, [pushSignal]);

  const reportLocalPlay = useCallback(
    async (positionSec: number) => {
      lastLocalUserPauseAtMsRef.current = 0;
      localPositionRef.current = Math.max(0, positionSec);
      localPlayingRef.current = true;
      setCurrentPositionSec(localPositionRef.current);
      setIsPlaying(true);
      setPhase('playing');
      await pushSignal('playing', {
        positionSec: localPositionRef.current,
        hReady: true,
        hPlaying: true,
        ePlaying: true,
      });
    },
    [pushSignal],
  );

  const reportLocalPause = useCallback(
    async (positionSec: number) => {
      lastLocalUserPauseAtMsRef.current = Date.now();
      localPositionRef.current = Math.max(0, positionSec);
      localPlayingRef.current = false;
      setCurrentPositionSec(localPositionRef.current);
      setIsPlaying(false);
      setPhase('paused');
      await pushSignal('paused', {
        positionSec: localPositionRef.current,
        hReady: true,
        hPlaying: false,
        ePlaying: false,
      });
    },
    [pushSignal],
  );

  const reportLocalSeek = useCallback(
    async (positionSec: number) => {
      const safePos = Math.max(0, positionSec);
      lastLocalSeekAtMsRef.current = Date.now();
      localPositionRef.current = safePos;
      setCurrentPositionSec(safePos);
      const isCurrentlyPlaying = localPlayingRef.current;
      await pushSignal('syncing', {
        positionSec: safePos,
        hReady: true,
        hPlaying: isCurrentlyPlaying,
      });
      setPhase(isCurrentlyPlaying ? 'playing' : 'paused');
    },
    [pushSignal],
  );

  // H é a referência da playlist: sempre que a faixa mudar no H, informa o videoId exato ao E
  const reportLocalVideoChanged = useCallback(
    async (videoId: string, title?: string) => {
      const cleanId = (videoId || '').trim();
      const cur = selectedVideoRef.current;
      if (!cur || !cleanId || !/^[A-Za-z0-9_-]{11}$/.test(cleanId)) return;
      if (cur.videoId === cleanId && startedPlaybackOnceRef.current) return;
      const nextUrl = cur.listId
        ? `https://www.youtube.com/watch?v=${cleanId}&list=${cur.listId}`
        : `https://www.youtube.com/watch?v=${cleanId}`;
      const nextVideo: YouTubeSelectedVideo = {
        ...cur,
        videoId: cleanId,
        videoUrl: nextUrl,
        title: title?.trim() ? title.trim() : cur.title,
      };
      selectedVideoRef.current = nextVideo;
      if (cur.videoId !== cleanId) {
        lastLocalSeekAtMsRef.current = Date.now();
        localPositionRef.current = 0;
        setCurrentPositionSec(0);
      }
      if (sessionIdRef.current) {
        await pushSignal('syncing', {
          videoId: nextVideo.videoId,
          videoUrl: nextVideo.videoUrl,
          videoTitle: nextVideo.title,
          positionSec: cur.videoId !== cleanId ? 0 : localPositionRef.current,
          hReady: true,
          hPlaying: localPlayingRef.current,
        });
      }
    },
    [pushSignal],
  );

  const reportLocalProgress = useCallback((positionSec: number) => {
    if (Number.isFinite(positionSec) && positionSec >= 0) {
      localPositionRef.current = positionSec;
      setCurrentPositionSec(positionSec);
    }
  }, []);

  const reportLocalQuality = useCallback((quality: string) => {
    if (quality) setActualQuality(quality);
  }, []);

  const reportPlayerError = useCallback(
    async (code: string, message: string) => {
      const normalizedCode = (code || '').toLowerCase();
      const isTimeoutErr =
        normalizedCode.includes('timeout') ||
        /timeout|tempo esgotado/i.test(message || '');
      const hasActiveVideo =
        Boolean(selectedVideoRef.current) &&
        (startedPlaybackOnceRef.current ||
          phaseRef.current === 'authorized' ||
          phaseRef.current === 'preparing' ||
          phaseRef.current === 'playing' ||
          phaseRef.current === 'paused' ||
          phaseRef.current === 'syncing');
      if (hasActiveVideo && (isTimeoutErr || normalizedCode === 'api_load_failed')) {
        setConnectionWarning(
          message || 'Tempo limite durante o vídeo — o player permanece aberto.',
        );
        return;
      }
      setErrorMessage(message);
      setPhase('error');
      await pushSignal('error', {
        errorCode: code,
        errorMessage: message,
        hPlaying: false,
      });
    },
    [pushSignal],
  );

  // Heartbeat periódico enviado como 'syncing' (NUNCA como um novo comando PLAY)
  useEffect(() => {
    if (phase !== 'playing' || !isLocalOnline || !sessionIdRef.current) return;
    const timer = window.setInterval(() => {
      if (localPlayingRef.current && sessionIdRef.current) {
        void pushSignal('syncing', {
          positionSec: localPositionRef.current,
          hReady: hReadyRef.current,
          eReady: eReadyRef.current,
          hPlaying: true,
        });
      }
    }, YOUTUBE_SYNC_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isLocalOnline, phase, pushSignal]);

  // Minimizar internamente no H — NUNCA encerra a sessão nem ativa PiP nativo
  const toggleMinimize = useCallback(() => {
    setIsMinimized((prev) => !prev);
  }, []);

  // Cancela somente a solicitação pendente, mantendo o navegador do YouTube e o vídeo atual abertos
  const cancelPendingAuthorization = useCallback(async () => {
    if (pendingSwitchRef.current) {
      const sw = pendingSwitchRef.current;
      pendingSwitchRef.current = null;
      setPendingSwitchExpiresAtMs(null);
      setPendingSwitchPhase('idle');
      if (roomCode && userUid && peerUid) {
        await pushSignal('ended', {
          requestId: sw.requestId,
          sessionId: null,
          videoId: sw.video.videoId,
          videoUrl: sw.video.videoUrl,
          videoTitle: sw.video.title,
          hPlaying: false,
          ePlaying: false,
          expiresAtMs: null,
        });
      }
      return;
    }
    const activeReqId = requestIdRef.current;
    const activeSesId = sessionIdRef.current;
    const activeVideo = selectedVideoRef.current;
    resetLocalState('idle');
    setAuthExpiresAtMs(null);
    if (activeReqId && roomCode && userUid && peerUid) {
      await pushSignal('ended', {
        requestId: activeReqId,
        sessionId: activeSesId,
        videoId: activeVideo?.videoId ?? null,
        videoUrl: activeVideo?.videoUrl ?? null,
        videoTitle: activeVideo?.title ?? null,
        hPlaying: false,
        ePlaying: false,
        expiresAtMs: null,
      });
    }
  }, [peerUid, pushSignal, resetLocalState, roomCode, userUid]);

  // Encerramento bidirecional iniciado por H
  const endSession = useCallback(async () => {
    if (endingInFlightRef.current) return;
    endingInFlightRef.current = true;
    const activeReqId = requestIdRef.current;
    const activeSesId = sessionIdRef.current;
    const activeVideo = selectedVideoRef.current;
    resetLocalState('idle');
    try {
      if (activeReqId && roomCode && userUid && peerUid) {
        await pushSignal('ending', {
          requestId: activeReqId,
          sessionId: activeSesId,
          videoId: activeVideo?.videoId ?? null,
          videoUrl: activeVideo?.videoUrl ?? null,
          videoTitle: activeVideo?.title ?? null,
          hPlaying: false,
          ePlaying: false,
          expiresAtMs: null,
        });
        await pushSignal('ended', {
          requestId: activeReqId,
          sessionId: activeSesId,
          videoId: activeVideo?.videoId ?? null,
          videoUrl: activeVideo?.videoUrl ?? null,
          videoTitle: activeVideo?.title ?? null,
          hPlaying: false,
          ePlaying: false,
          expiresAtMs: null,
        });
      }
    } finally {
      endingInFlightRef.current = false;
    }
  }, [peerUid, pushSignal, resetLocalState, roomCode, userUid]);

  // Respostas caso este dispositivo receba pedido de autorização (lado E)
  const respondIncomingAuth = useCallback(
    async (accept: boolean) => {
      const sig = incomingAuthSignal;
      if (!sig || !roomCode || !userUid) return;
      setIncomingAuthSignal(null);

      if (!accept) {
        requestIdRef.current = sig.requestId;
        await pushSignal('rejected', {
          fromUid: sig.fromUid,
          toUid: sig.toUid,
          requestId: sig.requestId,
          videoId: sig.videoId,
          videoUrl: sig.videoUrl,
          videoTitle: sig.videoTitle,
          expiresAtMs: null,
        });
        resetLocalState('idle');
        return;
      }

      const nextSesId = sig.sessionId || generateUniqueYouTubeId('yt_ses');
      requestIdRef.current = sig.requestId;
      sessionIdRef.current = nextSesId;
      if (sig.videoId && sig.videoUrl) {
        setSelectedVideo({
          videoId: sig.videoId,
          videoUrl: sig.videoUrl,
          title: sig.videoTitle ?? null,
          listId: extractYouTubeListId(sig.videoUrl) ?? undefined,
          listIndex: extractYouTubeListIndex(sig.videoUrl) ?? undefined,
        });
      }
      setPhase('authorized');
      await pushSignal('authorized', {
        fromUid: sig.fromUid,
        toUid: sig.toUid,
        requestId: sig.requestId,
        sessionId: nextSesId,
        videoId: sig.videoId,
        videoUrl: sig.videoUrl,
        videoTitle: sig.videoTitle,
        expiresAtMs: null,
      });
    },
    [incomingAuthSignal, pushSignal, resetLocalState, roomCode, userUid],
  );

  // Limpa se o pareamento for desfeito
  useEffect(() => {
    if (!isPaired && (phase !== 'idle' || browserOpen)) {
      setBrowserOpen(false);
      resetLocalState('idle');
    }
  }, [browserOpen, isPaired, phase, resetLocalState]);

  const openBrowser = useCallback(() => {
    setErrorMessage(null);
    setBrowserOpen(true);
  }, []);

  const openBrowserFromPlayer = useCallback(() => {
    setErrorMessage(null);
    setIsMinimized(true);
    setBrowserOpen(true);
  }, []);

  const expandFromBrowser = useCallback(() => {
    setBrowserOpen(false);
    setIsMinimized(false);
  }, []);

  const closeBrowser = useCallback(() => {
    if (pendingSwitchRef.current) {
      pendingSwitchRef.current = null;
      setPendingSwitchExpiresAtMs(null);
      setPendingSwitchPhase('idle');
    }
    setBrowserOpen(false);
  }, []);

  const dismissOutcome = useCallback(() => {
    if (pendingSwitchRef.current) {
      pendingSwitchRef.current = null;
      setPendingSwitchExpiresAtMs(null);
      setPendingSwitchPhase('idle');
      return;
    }
    resetLocalState('idle');
  }, [resetLocalState]);

  const browserAuthPhase: YouTubeUiPhase =
    pendingSwitchPhase !== 'idle' ? pendingSwitchPhase : phase;
  const browserAuthExpiresAtMs: number | null =
    pendingSwitchPhase !== 'idle' ? pendingSwitchExpiresAtMs : authExpiresAtMs;

  return {
    browserOpen,
    openBrowser,
    openBrowserFromPlayer,
    expandFromBrowser,
    closeBrowser,
    browserAuthPhase,
    browserAuthExpiresAtMs,
    phase,
    selectedVideo,
    isMinimized,
    toggleMinimize,
    authSecondsLeft,
    authExpiresAtMs,
    errorMessage,
    connectionWarning,
    incomingAuthSignal,
    remoteCommand,
    hReady,
    eReady,
    isPlaying,
    currentPositionSec,
    actualQuality,
    isSessionOverlayVisible,
    requestVideoAuthorization,
    retryAuthorization,
    cancelPendingAuthorization,
    respondIncomingAuth,
    reportPlayerReady,
    reportLocalPlay,
    reportLocalPause,
    reportLocalSeek,
    reportLocalVideoChanged,
    reportLocalProgress,
    reportLocalQuality,
    reportPlayerError,
    endSession,
    dismissOutcome,
  };
}
