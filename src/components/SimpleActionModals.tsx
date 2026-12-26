import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bell,
  Camera,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  Send,
  Trash2,
  VideoOff,
} from 'lucide-react';
import {
  formatFirestoreTimestamp,
  type DeviceNotificationDoc,
  type DeviceRole,
} from '../services/roomService';
import type { SignalDoc } from '../services/webrtcService';

export type ActiveModalType =
  | null
  | 'screen'
  | 'camera'
  | 'mic'
  | 'message'
  | 'notifications';

interface SimpleModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function SimpleModal({ title, onClose, children }: SimpleModalProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-5"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#11141B] border border-white/[0.1] overflow-hidden max-h-[88dvh] flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-white/20" aria-hidden="true" />
        </div>
        <div className="flex items-center px-5 py-3.5 border-b border-white/[0.07]">
          <h2 className="text-sm font-semibold text-[#F2F4F8]">{title}</h2>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

interface ScreenModalBodyProps {
  isPaired: boolean;
  role: DeviceRole | null;
  myUid: string | null;
  screenSignal: SignalDoc | null;
  remoteScreenStream: MediaStream | null;
  screenError: string | null;
  onRequestScreen: () => Promise<void>;
  onStartLocalScreen: () => Promise<void>;
  onStopScreen: () => Promise<void>;
}

export function ScreenModalBody({
  isPaired,
  role,
  myUid,
  screenSignal,
  remoteScreenStream,
  screenError,
  onRequestScreen,
  onStartLocalScreen,
  onStopScreen,
}: ScreenModalBodyProps) {
  const isWaiting =
    screenSignal?.status === 'ringing' && screenSignal.fromUid === myUid;
  const isConnectingStream =
    screenSignal?.status === 'accepted' && !remoteScreenStream;
  const isConnecting = isWaiting || isConnectingStream;
  const isActive = Boolean(remoteScreenStream);
  const isRejected = screenSignal?.status === 'rejected';

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#0D1017] border border-white/[0.06] py-8 px-4 text-center space-y-2">
        {isConnecting ? (
          <div className="inline-flex items-center justify-center gap-2 text-sm text-[#E2E6EF]">
            <span>Conectando</span>
            <Loader2
              className="w-4 h-4 animate-spin text-[#5C94FF]"
              aria-hidden="true"
            />
          </div>
        ) : (
          <>
            <Monitor className="w-6 h-6 text-[#7C879C] mx-auto" aria-hidden="true" />
            <p className="text-sm text-[#C5CDDC]">
              {isActive
                ? 'Transmissão em andamento.'
                : isRejected
                  ? 'Transmissão recusada no aparelho E.'
                  : isPaired
                    ? 'Pronto para ver a tela do aparelho E.'
                    : 'Conecte o aparelho E usando o código abaixo.'}
            </p>
          </>
        )}
      </div>

      {screenError ? (
        <p className="text-xs text-amber-300 leading-relaxed">{screenError}</p>
      ) : null}

      <div className="flex flex-col gap-2.5">
        {isActive || isConnecting ? (
          <button
            type="button"
            onClick={() => void onStopScreen()}
            className="w-full min-h-[46px] rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <MonitorOff className="w-4 h-4" aria-hidden="true" />
            <span>Encerrar transmissão</span>
          </button>
        ) : role === 'E' ? (
          <button
            type="button"
            disabled={!isPaired}
            onClick={() => void onStartLocalScreen()}
            className="w-full min-h-[46px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Compartilhar minha tela
          </button>
        ) : isRejected ? (
          <button
            type="button"
            disabled={!isPaired}
            onClick={() => void onRequestScreen()}
            className="w-full min-h-[46px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Tentar novamente
          </button>
        ) : (
          <button
            type="button"
            disabled={!isPaired}
            onClick={() => void onRequestScreen()}
            className="w-full min-h-[46px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Ver tela
          </button>
        )}
        <p className="text-[11px] text-[#7C879C] text-center">
          O Android sempre pede confirmação visível antes de transmitir a tela.
        </p>
      </div>
    </div>
  );
}

interface MediaModalBodyProps {
  mode: 'camera' | 'mic';
  isPaired: boolean;
  myUid: string | null;
  callSignal: SignalDoc | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraMuted: boolean;
  callError: string | null;
  onStartCall: (type: 'audio_call' | 'video_call') => Promise<void>;
  onEndCall: () => Promise<void>;
  onToggleMic: () => void;
  onToggleCamera: () => void;
}

export function MediaModalBody({
  mode,
  isPaired,
  myUid,
  callSignal,
  localStream,
  remoteStream,
  micMuted,
  cameraMuted,
  callError,
  onStartCall,
  onEndCall,
  onToggleMic,
  onToggleCamera,
}: MediaModalBodyProps) {
  const remoteRef = useRef<HTMLAudioElement | null>(null);
  const isVideo = mode === 'camera';

  useEffect(() => {
    if (!isVideo && remoteRef.current) {
      remoteRef.current.srcObject = remoteStream;
    }
  }, [isVideo, remoteStream]);

  const isCalling =
    callSignal?.status === 'ringing' && callSignal.fromUid === myUid;
  const isConnectingVideo =
    isVideo &&
    callSignal?.status === 'accepted' &&
    callSignal?.type === 'video_call' &&
    !remoteStream;
  const isInCall =
    callSignal?.status === 'accepted' || Boolean(localStream || remoteStream);

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#0D1017] border border-white/[0.06] py-8 px-4 text-center space-y-2">
        {isCalling || isConnectingVideo ? (
          <div className="inline-flex items-center justify-center gap-2 text-sm text-[#E2E6EF]">
            <span>Conectando</span>
            <Loader2
              className="w-4 h-4 animate-spin text-[#5C94FF]"
              aria-hidden="true"
            />
          </div>
        ) : (
          <>
            {isVideo ? (
              <Camera className="w-6 h-6 text-[#7C879C] mx-auto" aria-hidden="true" />
            ) : (
              <Mic className="w-6 h-6 text-[#7C879C] mx-auto" aria-hidden="true" />
            )}
            <p className="text-sm text-[#C5CDDC]">
              {isInCall
                ? isVideo
                  ? 'Câmera ativa.'
                  : 'Microfone ativo.'
                : isPaired
                  ? isVideo
                    ? 'Abre a câmera usando as permissões ativas no aparelho E.'
                    : 'Abre o microfone usando as permissões ativas no aparelho E.'
                  : 'Conecte o aparelho E usando o código abaixo.'}
            </p>
          </>
        )}
        {!isVideo && remoteStream ? (
          <audio ref={remoteRef} autoPlay className="hidden" />
        ) : null}
      </div>

      {callError ? (
        <p className="text-xs text-amber-300 leading-relaxed">{callError}</p>
      ) : null}

      {isInCall || isCalling ? (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={!localStream}
            onClick={onToggleMic}
            className="min-h-[44px] px-4 rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {micMuted ? <MicOff className="w-4 h-4 text-amber-300" /> : <Mic className="w-4 h-4" />}
            <span>{micMuted ? 'Ativar' : 'Silenciar'}</span>
          </button>

          {isVideo ? (
            <button
              type="button"
              disabled={!localStream}
              onClick={onToggleCamera}
              className="min-h-[44px] px-4 rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {cameraMuted ? <VideoOff className="w-4 h-4 text-amber-300" /> : <Camera className="w-4 h-4" />}
              <span>{cameraMuted ? 'Ligar' : 'Desligar'}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void onEndCall()}
            className="min-h-[44px] px-4 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            <span>Encerrar</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={!isPaired}
          onClick={() => void onStartCall(isVideo ? 'video_call' : 'audio_call')}
          className="w-full min-h-[46px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isVideo ? 'Abrir câmera' : 'Abrir microfone'}
        </button>
      )}
    </div>
  );
}

interface MessageModalBodyProps {
  isPaired: boolean;
  lastSentMessage: string | null;
  onSendMessage: (text: string) => Promise<void>;
}

export function MessageModalBody({
  isPaired,
  lastSentMessage,
  onSendMessage,
}: MessageModalBodyProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || !isPaired) return;
    setSending(true);
    try {
      await onSendMessage(cleaned);
      setText('');
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <p className="text-xs text-[#9AA5B8] leading-relaxed">
        {isPaired
          ? 'A mensagem aparecerá em destaque bem no meio da tela do celular E até ser confirmada com OK.'
          : 'Pareie o celular E primeiro para enviar mensagens na tela.'}
      </p>

      <textarea
        rows={3}
        maxLength={280}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Digite a mensagem para aparecer no meio da tela…"
        disabled={!isPaired || sending}
        className="w-full rounded-xl bg-[#0D1017] border border-white/[0.12] px-3.5 py-3 text-sm text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none resize-none disabled:opacity-50"
      />

      <div className="flex items-center justify-between gap-3">
        <span className="font-mono tabular-nums text-[11px] text-[#7C879C]">
          {text.length}/280
        </span>
        <button
          type="submit"
          disabled={!isPaired || !text.trim() || sending}
          className="min-h-[44px] px-5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          <span>{sending ? 'Enviando…' : 'Enviar'}</span>
        </button>
      </div>

      {lastSentMessage ? (
        <p className="text-xs text-[#7AA8FF] pt-2 border-t border-white/[0.06]">
          Última enviada: “{lastSentMessage}”
        </p>
      ) : null}
    </form>
  );
}

interface NotificationsModalBodyProps {
  isPaired: boolean;
  items: DeviceNotificationDoc[];
  onDelete: (id: string) => Promise<void>;
}

export function NotificationsModalBody({
  isPaired,
  items,
  onDelete,
}: NotificationsModalBodyProps) {
  if (!isPaired || items.length === 0) {
    return (
      <div className="h-full min-h-[260px] flex items-center justify-center">
        <div className="w-full rounded-xl bg-[#0D1017] border border-white/[0.06] py-9 px-4 text-center space-y-2.5">
          <Bell className="w-6 h-6 text-[#7C879C] mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-[#E2E6EF]">
            Nenhuma notificação recebida
          </p>
          <p className="text-xs text-[#8D98AD] leading-relaxed">
            {isPaired
              ? 'As notificações aparecerão aqui quando o app E estiver com a permissão Acesso a notificações ativada no Android.'
              : 'Conecte o aplicativo E com o código de pareamento para receber as notificações autorizadas.'}
          </p>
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

          <button
            type="button"
            onClick={() => void onDelete(item.id)}
            aria-label="Remover notificação"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#7C879C] hover:text-[#F2F4F8] hover:bg-white/[0.06] shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </article>
      ))}
    </div>
  );
}
