import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import {
  Bell,
  BellOff,
  Camera,
  Loader2,
  Mic,
  MicOff,
  MonitorOff,
  PhoneOff,
  Send,
  Trash2,
  VideoOff,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  formatDurationSeconds,
  type DeviceLockStatusKind,
} from '../lib/connectionState';
import {
  describeRtcPhaseLabel,
  mergePastedMessageText,
  resolveOutgoingMessageStatusLabel,
  type MediaCallDirection,
  type PeerConnPhase,
} from '../lib/rtcHelpers';
import { DeviceLockStatusIcon } from './DeviceLockStatusIcon';
import {
  formatFirestoreTimestamp,
  type DeviceNotificationDoc,
  type DeviceRole,
} from '../services/roomService';
import { formatSafeFirebaseError } from '../lib/firebase';
import { useKeyboardOffset } from '../lib/useKeyboardOffset';
import type { SignalDoc } from '../services/webrtcService';

export type ActiveModalType =
  | null
  | 'screen'
  | 'camera'
  | 'mic'
  | 'message'
  | 'notifications'
  | 'location';

interface SimpleModalProps {
  title: string;
  onClose: () => void;
  draggableSheet?: boolean;
  children: React.ReactNode;
}

export function SimpleModal({
  title,
  onClose,
  draggableSheet = false,
  children,
}: SimpleModalProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragMaxOffsetRef = useRef<number>(360);
  const dragOffsetRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const keyboardOffsetPx = useKeyboardOffset();

  useEffect(() => {
    dragOffsetRef.current = 0;
    setDragOffsetY(0);
  }, [title]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, [onClose]);

  const handleDragPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggableSheet) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const sheetHeight = sheetRef.current?.getBoundingClientRect().height ?? 360;
    dragMaxOffsetRef.current = Math.max(120, sheetHeight);
    dragStartYRef.current = event.clientY - dragOffsetRef.current;
    setIsDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore pointer capture unavailability
    }
  };

  const handleDragPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggableSheet || dragStartYRef.current === null) return;
    const rawDelta = event.clientY - dragStartYRef.current;
    // Impede arrastar para cima da posição padrão (min = 0) e limita ao fundo do painel
    const clamped = Math.max(0, Math.min(dragMaxOffsetRef.current, rawDelta));
    dragOffsetRef.current = clamped;
    setDragOffsetY(clamped);
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggableSheet || dragStartYRef.current === null) return;
    dragStartYRef.current = null;
    setIsDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore
    }

    const currentOffset = dragOffsetRef.current;
    const maxOffset = dragMaxOffsetRef.current;
    const dismissThreshold = Math.min(110, maxOffset * 0.32);

    if (currentOffset >= dismissThreshold) {
      dragOffsetRef.current = maxOffset;
      setDragOffsetY(maxOffset);
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
      }, 170);
    } else {
      dragOffsetRef.current = 0;
      setDragOffsetY(0);
    }
  };

  return (
    <div
      style={keyboardOffsetPx > 0 ? { paddingBottom: `${keyboardOffsetPx}px` } : undefined}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-5"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        style={{
          ...(draggableSheet
            ? {
                transform: `translate3d(0, ${dragOffsetY}px, 0)`,
                transition: isDragging ? 'none' : 'transform 180ms ease-out',
              }
            : undefined),
          ...(keyboardOffsetPx > 0
            ? { maxHeight: `calc(100dvh - ${keyboardOffsetPx + 12}px)` }
            : undefined),
        }}
        className="w-full max-w-md min-w-0 rounded-t-3xl sm:rounded-2xl bg-[#11141B] border border-white/[0.1] overflow-hidden max-h-[88dvh] flex flex-col will-change-transform"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          onPointerDown={draggableSheet ? handleDragPointerDown : undefined}
          onPointerMove={draggableSheet ? handleDragPointerMove : undefined}
          onPointerUp={draggableSheet ? finishDrag : undefined}
          onPointerCancel={draggableSheet ? finishDrag : undefined}
          className={`sm:hidden flex justify-center pt-3 pb-2 ${
            draggableSheet ? 'touch-none select-none cursor-grab active:cursor-grabbing' : ''
          }`}
          aria-hidden={!draggableSheet}
          role={draggableSheet ? 'slider' : undefined}
          aria-label={draggableSheet ? 'Arrastar painel para baixo' : undefined}
          aria-valuemin={draggableSheet ? 0 : undefined}
          aria-valuemax={draggableSheet ? 100 : undefined}
          aria-valuenow={
            draggableSheet
              ? Math.round((dragOffsetY / Math.max(1, dragMaxOffsetRef.current)) * 100)
              : undefined
          }
        >
          <div className="w-10 h-1 rounded-full bg-white/20" aria-hidden="true" />
        </div>
        <div className="flex items-center px-5 py-3.5 border-b border-white/[0.07]">
          <h2 className="text-sm font-semibold text-[#F2F4F8]">{title}</h2>
        </div>
        <div className="p-5 min-w-0 max-w-full overflow-x-hidden overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

interface ScreenModalBodyProps {
  isPaired: boolean;
  canRequestMedia?: boolean;
  lockBlockedReason?: string | null;
  lockStatusKind?: DeviceLockStatusKind;
  lockStatusLabel?: string;
  role: DeviceRole | null;
  myUid: string | null;
  screenSignal: SignalDoc | null;
  remoteScreenStream: MediaStream | null;
  screenConnPhase: PeerConnPhase;
  hasTurnServer: boolean;
  screenError: string | null;
  onRequestScreen: () => Promise<void>;
  onStartLocalScreen: () => Promise<void>;
  onStopScreen: () => Promise<void>;
}

export function ScreenModalBody({
  isPaired,
  canRequestMedia = true,
  lockBlockedReason = null,
  lockStatusKind = 'unknown',
  lockStatusLabel,
  role,
  myUid,
  screenSignal,
  remoteScreenStream,
  screenConnPhase,
  hasTurnServer,
  screenError,
  onRequestScreen,
  onStartLocalScreen,
  onStopScreen,
}: ScreenModalBodyProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setIsSubmitting(false);
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
  }, [screenSignal?.status, screenError]);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  const isWaiting =
    screenSignal?.status === 'ringing' && screenSignal.fromUid === myUid;
  const isConnectingStream =
    screenSignal?.status === 'accepted' &&
    !remoteScreenStream &&
    screenConnPhase !== 'failed';
  const isProcessing = isSubmitting || isWaiting || isConnectingStream;
  const isActive = Boolean(remoteScreenStream);
  const showTurnWarning = screenConnPhase === 'failed' && !hasTurnServer;

  const scheduleSubmitRelease = () => {
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
    }
    submitTimerRef.current = window.setTimeout(() => {
      setIsSubmitting(false);
      submitTimerRef.current = null;
    }, 600);
  };

  const handleRequestClick = async () => {
    setIsSubmitting(true);
    try {
      await onRequestScreen();
    } finally {
      scheduleSubmitRelease();
    }
  };

  const handleLocalStartClick = async () => {
    setIsSubmitting(true);
    try {
      await onStartLocalScreen();
    } finally {
      scheduleSubmitRelease();
    }
  };

  return (
    <div className="space-y-4">
      {role !== 'E' ? (
        <div className="flex justify-center pt-1 pb-1">
          <DeviceLockStatusIcon
            kind={lockStatusKind}
            label={lockStatusLabel}
            size="lg"
          />
        </div>
      ) : null}

      {screenError ? (
        <p className="text-xs text-amber-300 leading-relaxed">{screenError}</p>
      ) : null}

      {showTurnWarning ? (
        <p className="text-[11px] text-[#9AA5B8] leading-relaxed">
          Sem servidor TURN configurado, redes 4G/5G com CGNAT podem bloquear a conexão direta P2P.
        </p>
      ) : null}

      {isProcessing ? (
        <div className="py-3 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void onStopScreen()}
            className="flex-1 min-h-[48px] rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <MonitorOff className="w-4 h-4" aria-hidden="true" />
            <span>Encerrar transmissão</span>
          </button>
          <Loader2
            className="w-5 h-5 animate-spin text-[#5C94FF] shrink-0"
            aria-label="Processando solicitação"
          />
        </div>
      ) : isActive ? (
        <div className="py-3">
          <button
            type="button"
            onClick={() => void onStopScreen()}
            className="w-full min-h-[48px] rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <MonitorOff className="w-4 h-4" aria-hidden="true" />
            <span>Encerrar transmissão</span>
          </button>
        </div>
      ) : role === 'E' ? (
        <div className="py-3">
          <button
            type="button"
            disabled={!isPaired}
            onClick={() => void handleLocalStartClick()}
            className="w-full min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Compartilhar minha tela
          </button>
        </div>
      ) : (
        <div className="py-3">
          <button
            type="button"
            disabled={!isPaired || !canRequestMedia}
            onClick={() => void handleRequestClick()}
            className="w-full min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Iniciar
          </button>
          {isPaired && !canRequestMedia && lockBlockedReason ? (
            <p className="mt-2.5 text-center text-[11px] text-[#9AA5B8] leading-relaxed">
              {lockBlockedReason}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

interface MediaModalBodyProps {
  mode: 'camera' | 'mic';
  isPaired: boolean;
  canRequestMedia?: boolean;
  lockBlockedReason?: string | null;
  lockStatusKind?: DeviceLockStatusKind;
  lockStatusLabel?: string;
  myUid: string | null;
  callSignal: SignalDoc | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  connPhase: PeerConnPhase;
  callDurationSec: number;
  hasTurnServer: boolean;
  micMuted: boolean;
  cameraMuted: boolean;
  callError: string | null;
  onStartCall: (
    type: 'audio_call' | 'video_call',
    direction: MediaCallDirection,
  ) => Promise<void>;
  onEndCall: () => Promise<void>;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  useExternalAudioElement?: boolean;
  externalAudioBlocked?: boolean;
  onUnlockExternalAudio?: () => void;
}

export function MediaModalBody({
  mode,
  isPaired,
  canRequestMedia = true,
  lockBlockedReason = null,
  lockStatusKind = 'unknown',
  lockStatusLabel,
  myUid,
  callSignal,
  localStream,
  remoteStream,
  connPhase,
  callDurationSec,
  hasTurnServer,
  micMuted,
  cameraMuted,
  callError,
  onStartCall,
  onEndCall,
  onToggleMic,
  onToggleCamera,
  useExternalAudioElement = false,
  externalAudioBlocked = false,
  onUnlockExternalAudio,
}: MediaModalBodyProps) {
  const remoteRef = useRef<HTMLAudioElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitTimerRef = useRef<number | null>(null);
  const isVideo = mode === 'camera';

  useEffect(() => {
    setIsSubmitting(false);
    if (submitTimerRef.current !== null) {
      window.clearTimeout(submitTimerRef.current);
      submitTimerRef.current = null;
    }
  }, [callSignal?.status, callError]);

  useEffect(() => {
    return () => {
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const el = remoteRef.current;
    if (isVideo || useExternalAudioElement || !el) return;
    el.srcObject = remoteStream;
    if (remoteStream && remoteStream.getAudioTracks().length > 0) {
      void el.play().then(
        () => setAudioBlocked(false),
        () => setAudioBlocked(true),
      );
    } else {
      setAudioBlocked(false);
    }
  }, [isVideo, remoteStream, useExternalAudioElement]);

  const effectiveAudioBlocked = useExternalAudioElement
    ? externalAudioBlocked
    : audioBlocked;

  const handleUnlockAudio = () => {
    if (useExternalAudioElement) {
      onUnlockExternalAudio?.();
      return;
    }
    const el = remoteRef.current;
    if (!el) return;
    void el.play().then(
      () => setAudioBlocked(false),
      () => setAudioBlocked(true),
    );
  };

  const isCalling =
    callSignal?.status === 'ringing' && callSignal.fromUid === myUid;
  const isMatchingActiveType = isVideo
    ? callSignal?.type === 'video_call'
    : callSignal?.type === 'audio_call';
  const isConnectingRemote =
    isMatchingActiveType &&
    callSignal?.status === 'accepted' &&
    connPhase !== 'connected' &&
    connPhase !== 'failed';
  const isProcessing = isSubmitting || isCalling || isConnectingRemote;
  const isInCall =
    (callSignal?.status === 'accepted' && isMatchingActiveType) ||
    Boolean(localStream || remoteStream);
  const showTurnWarning = connPhase === 'failed' && !hasTurnServer;

  const handleStartClick = async (direction: MediaCallDirection) => {
    setIsSubmitting(true);
    let failed = false;
    try {
      await onStartCall(isVideo ? 'video_call' : 'audio_call', direction);
    } catch {
      failed = true;
    } finally {
      if (submitTimerRef.current !== null) {
        window.clearTimeout(submitTimerRef.current);
        submitTimerRef.current = null;
      }
      if (failed) {
        setIsSubmitting(false);
      } else {
        submitTimerRef.current = window.setTimeout(() => {
          setIsSubmitting(false);
          submitTimerRef.current = null;
        }, 400);
      }
    }
  };

  return (
    <div className="space-y-4">

      {!isVideo && !useExternalAudioElement && remoteStream ? (
        <audio ref={remoteRef} autoPlay playsInline className="hidden" />
      ) : null}

      {callError ? (
        <p className="text-xs text-amber-300 leading-relaxed">{callError}</p>
      ) : null}

      {showTurnWarning ? (
        <p className="text-[11px] text-[#9AA5B8] leading-relaxed">
          Sem servidor TURN configurado, redes 4G/5G com CGNAT podem bloquear o áudio/vídeo direto.
        </p>
      ) : null}

      {isProcessing ? (
        <div className="py-3 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void onEndCall()}
            className="flex-1 min-h-[48px] rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" aria-hidden="true" />
            <span>Encerrar</span>
          </button>
          <Loader2
            className="w-5 h-5 animate-spin text-[#5C94FF] shrink-0"
            aria-label="Processando solicitação"
          />
        </div>
      ) : isInCall ? (
        <div className="space-y-3 py-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[#C5CDDC]">
            <span>
              {connPhase === 'connected'
                ? isVideo
                  ? `Câmera conectada · ${formatDurationSeconds(callDurationSec)}`
                  : `Conectado ${formatDurationSeconds(callDurationSec)}`
                : describeRtcPhaseLabel(connPhase)}
            </span>

            {!isVideo && effectiveAudioBlocked ? (
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="min-h-[40px] px-3 rounded-xl bg-[#5C94FF] text-[#070A10] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ativar som</span>
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {localStream ? (
              <button
                type="button"
                onClick={onToggleMic}
                className="min-h-[48px] w-[112px] min-w-[112px] justify-center shrink-0 px-3 rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer"
              >
                {micMuted ? (
                  <MicOff className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                )}
                <span>{micMuted ? 'Ativar' : 'Silenciar'}</span>
              </button>
            ) : null}

            {isVideo && localStream?.getVideoTracks().length ? (
              <button
                type="button"
                onClick={onToggleCamera}
                className="min-h-[48px] px-4 rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer"
              >
                {cameraMuted ? (
                  <VideoOff className="w-4 h-4 text-amber-300" aria-hidden="true" />
                ) : (
                  <Camera className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                )}
                <span>{cameraMuted ? 'Ligar câm.' : 'Desligar câm.'}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void onEndCall()}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" aria-hidden="true" />
              <span>Encerrar</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="py-2 flex flex-col gap-3">
          <button
            type="button"
            disabled={!isPaired || !canRequestMedia}
            onClick={() => void handleStartClick('recvonly')}
            className="w-full min-h-[48px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isVideo ? 'Iniciar' : 'Ouvir'}
          </button>

          <button
            type="button"
            disabled={!isPaired || !canRequestMedia}
            onClick={() => void handleStartClick('sendrecv')}
            className="w-full min-h-[48px] rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-[#E2E6EF] text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isVideo
              ? 'Chamada de vídeo'
              : 'Ligação'}
          </button>

          {isPaired && !canRequestMedia && lockBlockedReason ? (
            <p className="text-center text-[11px] text-[#9AA5B8] leading-relaxed">
              {lockBlockedReason}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

interface MessageModalBodyProps {
  isPaired: boolean;
  myUid: string | null;
  messageSignal: SignalDoc | null;
  lastSentMessage: string | null;
  onSendMessage: (text: string) => Promise<void>;
  onCancelPendingMessage: () => Promise<void>;
}

export function MessageModalBody({
  isPaired,
  myUid,
  messageSignal,
  lastSentMessage,
  onSendMessage,
  onCancelPendingMessage,
}: MessageModalBodyProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const isMySignal =
    Boolean(myUid) &&
    messageSignal?.fromUid === myUid &&
    (Boolean(messageSignal.messageText) || (messageSignal.chunkCount ?? 0) > 1);
  const shownText =
    isMySignal && messageSignal?.messageText
      ? messageSignal.messageText.length > 500
        ? `${messageSignal.messageText.slice(0, 500)}…`
        : messageSignal.messageText
      : lastSentMessage;
  const statusInfo = isMySignal
    ? resolveOutgoingMessageStatusLabel(messageSignal!.status)
    : null;
  const canCancel = isMySignal && messageSignal?.status === 'ringing';

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = event.clipboardData?.getData('text') ?? '';
    if (!pasted) return;
    event.preventDefault();
    const el = event.currentTarget;
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? start;
    const { nextText, nextCursor } = mergePastedMessageText({
      currentText: text,
      pastedText: pasted,
      selectionStart: start,
      selectionEnd: end,
    });
    setText(nextText);
    if (sendError) setSendError(null);
    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (target) {
        target.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || !isPaired) return;
    setSending(true);
    setSendError(null);
    try {
      await onSendMessage(cleaned);
      setText('');
    } catch (err) {
      setSendError(
        formatSafeFirebaseError(
          err,
          'Não foi possível enviar a mensagem agora.',
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const handleCancel = async () => {
    setCanceling(true);
    setSendError(null);
    try {
      await onCancelPendingMessage();
    } catch (err) {
      setSendError(
        formatSafeFirebaseError(
          err,
          'Não foi possível cancelar a mensagem.',
        ),
      );
    } finally {
      setCanceling(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4 min-w-0 max-w-full overflow-x-hidden">
      <textarea
        ref={textareaRef}
        rows={5}
        value={text}
        onPaste={handlePaste}
        onChange={(event) => {
          setText(event.target.value);
          if (sendError) setSendError(null);
        }}
        placeholder="Digite aqui…"
        disabled={!isPaired || sending}
        className="w-full min-h-[104px] rounded-xl bg-[#0D1017] border border-white/[0.12] px-3.5 py-3 text-sm text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none resize-none disabled:opacity-50"
      />

      {sendError ? (
        <p className="min-w-0 max-w-full max-h-32 overflow-y-auto text-xs text-amber-300 leading-relaxed break-words [overflow-wrap:anywhere] whitespace-normal">{sendError}</p>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        <button
          type="submit"
          disabled={!isPaired || !text.trim() || sending}
          className="min-h-[48px] px-5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          <span>{sending ? 'Enviando…' : 'Enviar'}</span>
        </button>
      </div>

      {shownText ? (
        <div className="pt-3 border-t border-white/[0.06] space-y-2 min-w-0 max-w-full">
          <p className="min-w-0 max-w-full max-h-40 overflow-y-auto text-xs text-[#E2E6EF] break-words [overflow-wrap:anywhere] whitespace-pre-wrap">
            Última enviada: “{shownText}”
          </p>
          <div className="flex items-center justify-between gap-2">
            {statusInfo ? (
              <span
                className={`text-[11px] ${
                  statusInfo.tone === 'confirmed'
                    ? 'text-emerald-300'
                    : statusInfo.tone === 'rejected'
                      ? 'text-rose-300'
                      : 'text-[#7AA8FF]'
                }`}
              >
                {statusInfo.label}
              </span>
            ) : (
              <span />
            )}
            {canCancel ? (
              <button
                type="button"
                disabled={canceling}
                onClick={() => void handleCancel()}
                className="min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium text-[#9AA5B8] hover:text-[#F2F4F8] hover:bg-white/[0.06] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                <span>{canceling ? 'Cancelando…' : 'Cancelar'}</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </form>
  );
}

interface NotificationsModalBodyProps {
  isPaired: boolean;
  items: DeviceNotificationDoc[];
  loading?: boolean;
  error?: string | null;
  onDelete: (id: string) => Promise<void>;
  onBlockApp?: (appName: string) => void;
}

export function NotificationsModalBody({
  isPaired,
  items,
  loading = false,
  error = null,
  onDelete,
  onBlockApp,
}: NotificationsModalBodyProps) {
  if (loading && items.length === 0) {
    return (
      <div className="h-full min-h-[260px] flex items-center justify-center">
        <div className="w-full rounded-xl bg-[#0D1017] border border-white/[0.06] py-9 px-4 text-center space-y-2.5">
          <Loader2
            className="w-6 h-6 animate-spin text-[#5C94FF] mx-auto"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-[#E2E6EF]">
            Carregando notificações…
          </p>
        </div>
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className="h-full min-h-[260px] flex items-center justify-center">
        <div className="w-full rounded-xl bg-[#0D1017] border border-amber-400/30 py-9 px-4 text-center space-y-2.5">
          <Bell className="w-6 h-6 text-amber-300 mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-[#E2E6EF]">
            Não foi possível sincronizar
          </p>
          <p className="text-xs text-amber-300 leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  if (!isPaired || items.length === 0) {
    return (
      <div className="h-full min-h-[260px] flex items-center justify-center">
        <div className="w-full rounded-xl bg-[#0D1017] border border-white/[0.06] py-9 px-4 text-center space-y-2.5">
          <Bell className="w-6 h-6 text-[var(--color-accent)] mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-[#E2E6EF]">
            Nenhuma notificação recebida
          </p>
          {!isPaired ? (
            <p className="text-xs text-[#8D98AD] leading-relaxed">
              Conecte o outro aparelho com o código de pareamento para receber as notificações autorizadas.
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <article
          key={item.id}
          className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-3.5 flex items-start justify-between gap-3"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-[11px] text-[#7C879C]">
              <span className="font-medium text-[#7AA8FF] truncate">
                {item.appName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {formatFirestoreTimestamp(item.receivedAt)}
              </span>
            </div>
            {item.title ? (
              <p className="text-xs font-semibold text-[#F2F4F8] break-words">
                {item.title}
              </p>
            ) : null}
            {item.body ? (
              <p className="text-xs text-[#A6B0C2] leading-relaxed break-words">
                {item.body}
              </p>
            ) : null}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onBlockApp ? (
              <button
                type="button"
                data-testid="notif_block_button"
                onClick={() => onBlockApp(item.appName)}
                aria-label={`Bloquear notificações de ${item.appName || 'este app'}`}
                title="Bloquear este tipo de notificação"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#7C879C] hover:text-amber-300 hover:bg-white/[0.06] shrink-0 cursor-pointer"
              >
                <BellOff className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void onDelete(item.id)}
              aria-label="Remover notificação"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#7C879C] hover:text-[#F2F4F8] hover:bg-white/[0.06] shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

interface BlockedNotificationsBodyProps {
  blockedApps: string[];
  silencedItems: DeviceNotificationDoc[];
  onUnblockApp: (appName: string) => void;
  onDelete: (id: string) => Promise<void>;
}

export function BlockedNotificationsBody({
  blockedApps,
  silencedItems,
  onUnblockApp,
  onDelete,
}: BlockedNotificationsBodyProps) {
  if (blockedApps.length === 0 && silencedItems.length === 0) {
    return (
      <div className="h-full min-h-[260px] flex items-center justify-center">
        <div className="w-full rounded-xl bg-[#0D1017] border border-white/[0.06] py-9 px-4 text-center space-y-2.5">
          <BellOff className="w-6 h-6 text-[var(--color-accent)] mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-[#E2E6EF]">
            Nenhuma notificação bloqueada
          </p>
          <p className="text-xs text-[#8D98AD] leading-relaxed">
            Use o ícone de bloqueio ao lado da lixeira para silenciar um tipo de notificação.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {blockedApps.length > 0 ? (
        <section aria-label="Apps bloqueados" className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#7C879C] px-0.5">
            Apps silenciados
          </h3>
          <div className="space-y-2">
            {blockedApps.map((appName) => (
              <div
                key={appName}
                className="rounded-xl bg-[#0D1017] border border-white/[0.07] px-3.5 py-2 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BellOff className="w-4 h-4 text-[#7C879C] shrink-0" aria-hidden="true" />
                  <span className="text-xs font-medium text-[#E2E6EF] truncate">
                    {appName}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="notif_unblock_button"
                  onClick={() => onUnblockApp(appName)}
                  aria-label={`Desbloquear notificações de ${appName}`}
                  className="min-h-[44px] px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-[#7AA8FF] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Desbloquear</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Histórico de notificações silenciadas" className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#7C879C] px-0.5">
          Silenciadas
        </h3>
        {silencedItems.length === 0 ? (
          <div className="rounded-xl bg-[#0D1017] border border-white/[0.06] py-6 px-4 text-center">
            <p className="text-xs text-[#8D98AD]">
              Nenhuma mensagem silenciada recebida ainda.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {silencedItems.map((item) => (
              <article
                key={item.id}
                className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-3.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-[11px] text-[#7C879C]">
                    <span className="font-medium text-[#9AA5B8] truncate">
                      {item.appName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums whitespace-nowrap">
                      {formatFirestoreTimestamp(item.receivedAt)}
                    </span>
                  </div>
                  {item.title ? (
                    <p className="text-xs font-semibold text-[#E2E6EF] break-words">
                      {item.title}
                    </p>
                  ) : null}
                  {item.body ? (
                    <p className="text-xs text-[#8D98AD] leading-relaxed break-words">
                      {item.body}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => void onDelete(item.id)}
                  aria-label="Remover notificação silenciada"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#7C879C] hover:text-[#F2F4F8] hover:bg-white/[0.06] shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
