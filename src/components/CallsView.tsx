import { useEffect, useRef } from 'react';
import {
  Camera,
  Link2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  ShieldCheck,
  Video,
  VideoOff,
} from 'lucide-react';
import type { SignalDoc } from '../services/webrtcService';
import type {
  AppSection,
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';

interface CallsViewProps {
  snapshot: HEConnectionSnapshot;
  profiles: DeviceProfiles;
  myUid: string | null;
  callSignal: SignalDoc | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  cameraMuted: boolean;
  callError: string | null;
  onStartCall: (mode: 'audio_call' | 'video_call') => Promise<void>;
  onAcceptCall: () => Promise<void>;
  onRejectCall: () => Promise<void>;
  onEndCall: () => Promise<void>;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onNavigate: (section: AppSection) => void;
  onOpenPrivacy: () => void;
}

export function CallsView({
  snapshot,
  profiles,
  myUid,
  callSignal,
  localStream,
  remoteStream,
  micMuted,
  cameraMuted,
  callError,
  onStartCall,
  onAcceptCall,
  onRejectCall,
  onEndCall,
  onToggleMic,
  onToggleCamera,
  onNavigate,
  onOpenPrivacy,
}: CallsViewProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  const canCall = snapshot.fase === 'conectado';
  const isIncoming =
    callSignal?.status === 'ringing' &&
    Boolean(myUid) &&
    callSignal.toUid === myUid;
  const isOutgoing =
    callSignal?.status === 'ringing' &&
    Boolean(myUid) &&
    callSignal.fromUid === myUid;
  const isInCall = callSignal?.status === 'accepted' || Boolean(localStream || remoteStream);
  const isVideoMode = callSignal?.type === 'video_call';

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8D98AD]">Comunicação</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F4F8] mt-1">
            Chamadas de vídeo e áudio
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenPrivacy}
          className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#11141B] hover:bg-[#171B24] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
          <span>Câmera e microfone</span>
        </button>
      </header>

      {/* Chamada recebida — exige autorização explícita */}
      {isIncoming ? (
        <section className="rounded-2xl bg-[#11141B] border border-[#5C94FF]/45 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#7AA8FF]">
              {isVideoMode ? 'Chamada de vídeo recebida' : 'Chamada de áudio recebida'}
            </p>
            <h2 className="text-lg font-semibold text-[#F2F4F8] mt-1">
              {profiles.nomeDispositivoE} está chamando
            </h2>
            <p className="text-xs text-[#9AA5B8] mt-1">
              Microfone {isVideoMode ? 'e câmera ' : ''}só serão ativados se você aceitar.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void onRejectCall()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-sm font-medium text-[#E2E6EF] cursor-pointer"
            >
              Recusar
            </button>
            <button
              type="button"
              onClick={() => void onAcceptCall()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
            >
              Aceitar
            </button>
          </div>
        </section>
      ) : null}

      {/* Área ativa de chamada WebRTC */}
      {isInCall || isOutgoing ? (
        <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] overflow-hidden">
          <div className="relative bg-[#0D1017] min-h-[260px] sm:min-h-[340px] flex items-center justify-center">
            {remoteStream && isVideoMode ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="w-full h-full max-h-[420px] object-cover"
              />
            ) : (
              <div className="text-center p-6 space-y-2">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#171B24] border border-white/[0.1] flex items-center justify-center">
                  {isVideoMode ? (
                    <Video className="w-6 h-6 text-[#5C94FF]" aria-hidden="true" />
                  ) : (
                    <Phone className="w-6 h-6 text-[#5C94FF]" aria-hidden="true" />
                  )}
                </div>
                <h2 className="text-base font-semibold text-[#F2F4F8]">
                  {isOutgoing
                    ? `Chamando ${profiles.nomeDispositivoE}…`
                    : `Chamada ${isVideoMode ? 'de vídeo' : 'de áudio'} ativa`}
                </h2>
                <p className="text-xs text-[#8D98AD]">
                  {isOutgoing
                    ? 'Aguardando confirmação explícita no outro aparelho.'
                    : 'Conexão direta criptografada via WebRTC.'}
                </p>
                {remoteStream && !isVideoMode ? (
                  <audio ref={remoteVideoRef} autoPlay className="hidden" />
                ) : null}
              </div>
            )}

            {localStream && isVideoMode ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="absolute bottom-3 right-3 w-28 sm:w-36 aspect-[3/4] sm:aspect-video rounded-xl object-cover border border-white/[0.16] bg-black"
              />
            ) : null}
          </div>

          <div className="px-5 py-4 border-t border-white/[0.08] bg-[#11141B] flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onToggleMic}
              disabled={!localStream}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-sm font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {micMuted ? (
                <>
                  <MicOff className="w-4 h-4 text-amber-300" aria-hidden="true" />
                  <span>Ativar microfone</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>Silenciar</span>
                </>
              )}
            </button>

            {isVideoMode ? (
              <button
                type="button"
                onClick={onToggleCamera}
                disabled={!localStream}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-sm font-medium text-[#F2F4F8] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {cameraMuted ? (
                  <>
                    <VideoOff className="w-4 h-4 text-amber-300" aria-hidden="true" />
                    <span>Ligar câmera</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    <span>Desligar câmera</span>
                  </>
                )}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => void onEndCall()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" aria-hidden="true" />
              <span>Encerrar</span>
            </button>
          </div>
        </section>
      ) : null}

      {/* Estado atual dos sensores de comunicação */}
      <section
        aria-label="Estado da câmera e do microfone"
        className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/[0.07]">
          <div>
            <p className="text-xs text-[#7C879C]">Dispositivo pareado</p>
            <h2 className="text-lg font-semibold text-[#F2F4F8] mt-0.5">
              {profiles.nomeDispositivoE}
            </h2>
          </div>
          <span className="text-xs text-[#8D98AD]">
            {canCall ? 'Pronto para ligar' : 'Aguardando conexão com o app E'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5">
          <div className="rounded-xl bg-[#0D1017] border border-white/[0.06] p-4 flex items-center gap-3.5">
            <Mic className="w-5 h-5 text-[#7C879C] shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[#D6DCE8]">Microfone</p>
              <p className="text-xs text-[#7C879C] mt-0.5">
                {snapshot.privacidade.microfone.estado === 'ativo'
                  ? 'Em uso durante a chamada'
                  : 'Desligado · sem captura ativa'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#0D1017] border border-white/[0.06] p-4 flex items-center gap-3.5">
            <Camera className="w-5 h-5 text-[#7C879C] shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-[#D6DCE8]">Câmera</p>
              <p className="text-xs text-[#7C879C] mt-0.5">
                {snapshot.privacidade.camera.estado === 'ativo'
                  ? 'Em uso durante a chamada'
                  : 'Desligada · sem captura ativa'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {callError ? (
        <p className="text-sm text-amber-300">{callError}</p>
      ) : null}

      {/* Modos de chamada */}
      {!isInCall && !isOutgoing ? (
        <section aria-label="Opções de chamada" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center">
                <Phone className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-[#F2F4F8] mt-4">
                Chamada de áudio
              </h3>
              <p className="text-sm text-[#9AA5B8] mt-2 leading-relaxed">
                Conversa por voz via WebRTC direto entre os dois celulares,
                ativando o microfone somente após autorização visível.
              </p>
            </div>
            <button
              type="button"
              disabled={!canCall}
              onClick={() => void onStartCall('audio_call')}
              className={`w-full min-h-[48px] px-4 py-3 rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                canCall
                  ? 'bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] font-semibold cursor-pointer'
                  : 'bg-[#171B24] border border-white/[0.08] text-[#7C879C] cursor-not-allowed'
              }`}
            >
              <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {canCall ? 'Iniciar chamada de áudio' : 'Indisponível até conectar E'}
              </span>
            </button>
          </article>

          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center">
                <Video className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
              </div>
              <h3 className="text-base font-semibold text-[#F2F4F8] mt-4">
                Chamada de vídeo
              </h3>
              <p className="text-sm text-[#9AA5B8] mt-2 leading-relaxed">
                Ligação com vídeo bilateral via WebRTC. Câmera e microfone
                exibem o indicador nativo do Android durante toda a chamada.
              </p>
            </div>
            <button
              type="button"
              disabled={!canCall}
              onClick={() => void onStartCall('video_call')}
              className={`w-full min-h-[48px] px-4 py-3 rounded-xl text-sm font-medium flex items-center justify-center gap-2 transition-colors ${
                canCall
                  ? 'bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.12] text-[#F2F4F8] cursor-pointer'
                  : 'bg-[#171B24] border border-white/[0.08] text-[#7C879C] cursor-not-allowed'
              }`}
            >
              <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {canCall ? 'Iniciar chamada de vídeo' : 'Indisponível até conectar E'}
              </span>
            </button>
          </article>
        </section>
      ) : null}

      {!canCall ? (
        <section className="rounded-2xl bg-[#0D1016] border border-white/[0.07] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-sm text-[#9AA5B8] leading-relaxed max-w-2xl">
            Pareie os dois celulares na aba Conexão usando suas contas Google
            para habilitar chamadas reais via WebRTC gratuito.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('conexao')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Ver conexão</span>
          </button>
        </section>
      ) : null}
    </div>
  );
}
