import { useEffect, useRef } from 'react';
import { Link2, Monitor, MonitorOff, ShieldCheck } from 'lucide-react';
import type { DeviceRole } from '../services/roomService';
import type { SignalDoc } from '../services/webrtcService';
import type {
  AppSection,
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';

interface ScreenShareViewProps {
  snapshot: HEConnectionSnapshot;
  profiles: DeviceProfiles;
  role: DeviceRole | null;
  myUid: string | null;
  screenSignal: SignalDoc | null;
  remoteScreenStream: MediaStream | null;
  screenError: string | null;
  onRequestScreen: () => Promise<void>;
  onAcceptScreenShare: () => Promise<void>;
  onRejectScreenShare: () => Promise<void>;
  onStopScreenShare: () => Promise<void>;
  onNavigate: (section: AppSection) => void;
  onOpenPrivacy: () => void;
}

export function ScreenShareView({
  snapshot,
  profiles,
  role,
  myUid,
  screenSignal,
  remoteScreenStream,
  screenError,
  onRequestScreen,
  onAcceptScreenShare,
  onRejectScreenShare,
  onStopScreenShare,
  onNavigate,
  onOpenPrivacy,
}: ScreenShareViewProps) {
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteScreenStream;
    }
  }, [remoteScreenStream]);

  const canRequest = snapshot.fase === 'conectado';
  const isIncomingRequest =
    screenSignal?.status === 'ringing' &&
    Boolean(myUid) &&
    screenSignal.toUid === myUid;
  const isOutgoingRequest =
    screenSignal?.status === 'ringing' &&
    Boolean(myUid) &&
    screenSignal.fromUid === myUid;
  const isActive =
    screenSignal?.status === 'accepted' ||
    Boolean(remoteScreenStream) ||
    snapshot.compartilhamentoTela === 'ativo';

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8D98AD]">Tela</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F4F8] mt-1">
            Compartilhamento de tela
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenPrivacy}
          className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#11141B] hover:bg-[#171B24] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
          <span>Regras do Android</span>
        </button>
      </header>

      {/* Pedido recebido no dispositivo E */}
      {isIncomingRequest ? (
        <section className="rounded-2xl bg-[#11141B] border border-[#5C94FF]/45 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#7AA8FF]">
              Pedido de compartilhamento de tela
            </p>
            <h2 className="text-lg font-semibold text-[#F2F4F8] mt-1">
              O celular H solicitou visualizar sua tela
            </h2>
            <p className="text-xs text-[#9AA5B8] mt-1">
              Ao aceitar, o sistema abrirá a confirmação oficial para escolher o
              que compartilhar. Você pode encerrar quando quiser.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void onRejectScreenShare()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-sm font-medium text-[#E2E6EF] cursor-pointer"
            >
              Recusar
            </button>
            <button
              type="button"
              onClick={() => void onAcceptScreenShare()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold cursor-pointer"
            >
              Autorizar e compartilhar
            </button>
          </div>
        </section>
      ) : null}

      {/* Área principal de transmissão */}
      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] overflow-hidden">
        {remoteScreenStream ? (
          <div className="bg-black flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full max-h-[540px] object-contain"
            />
          </div>
        ) : (
          <div className="min-h-[280px] sm:min-h-[340px] flex flex-col items-center justify-center p-6 text-center bg-[#0D1017]">
            <div className="w-12 h-12 rounded-2xl bg-[#151923] border border-white/[0.1] flex items-center justify-center mb-4">
              <Monitor className="w-5 h-5 text-[#8D98AD]" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-semibold text-[#F2F4F8]">
              {isOutgoingRequest
                ? `Aguardando autorização em ${profiles.nomeDispositivoE}`
                : isActive
                  ? 'Compartilhamento de tela em andamento'
                  : 'Nenhuma transmissão de tela ativa'}
            </h2>
            <p className="text-sm text-[#9AA5B8] mt-2 leading-relaxed max-w-lg">
              {isOutgoingRequest
                ? 'O pedido foi enviado. A tela só será transmitida se a pessoa aceitar no outro aparelho.'
                : `A tela de ${profiles.nomeDispositivoE} só aparece aqui após confirmação explícita no próprio aparelho E.`}
            </p>

            <div className="mt-6 flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
              {isActive || isOutgoingRequest ? (
                <button
                  type="button"
                  onClick={() => void onStopScreenShare()}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <MonitorOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Encerrar compartilhamento</span>
                </button>
              ) : canRequest && role !== 'E' ? (
                <button
                  type="button"
                  onClick={() => void onRequestScreen()}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
                >
                  Solicitar tela de {profiles.nomeDispositivoE}
                </button>
              ) : canRequest && role === 'E' ? (
                <button
                  type="button"
                  onClick={() => void onAcceptScreenShare()}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
                >
                  Compartilhar minha tela com H
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled
                    className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-[#171B24] border border-white/[0.08] text-sm font-medium text-[#7C879C] cursor-not-allowed"
                  >
                    Solicitação disponível após conectar E
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('conexao')}
                    className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Preparar conexão</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="px-5 sm:px-6 py-4 border-t border-white/[0.08] bg-[#11141B] flex flex-wrap items-center justify-between gap-2 text-xs text-[#8D98AD]">
          <span>
            Estado do recurso:{' '}
            {isActive
              ? 'Em uso'
              : isOutgoingRequest || isIncomingRequest
                ? 'Aguardando autorização'
                : 'Inativo'}
          </span>
          {remoteScreenStream ? (
            <button
              type="button"
              onClick={() => void onStopScreenShare()}
              className="text-xs font-medium text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              Encerrar transmissão
            </button>
          ) : (
            <span className="font-mono">MediaProjection no Android</span>
          )}
        </div>
      </section>

      {screenError ? (
        <p className="text-sm text-amber-300">{screenError}</p>
      ) : null}

      {/* Fluxo obrigatório e transparente no Android */}
      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#F2F4F8]">
          Fluxo obrigatório de autorização no Android
        </h2>
        <ol className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          <li className="space-y-1.5">
            <span className="font-mono tabular-nums text-xs text-[#5C94FF]">
              Etapa 1
            </span>
            <h3 className="text-sm font-semibold text-[#F2F4F8]">
              Pedido enviado por H
            </h3>
            <p className="text-sm text-[#9AA5B8] leading-relaxed">
              O aplicativo H envia apenas um aviso pedindo para ver a tela.
              Nenhuma captura começa automaticamente.
            </p>
          </li>

          <li className="space-y-1.5">
            <span className="font-mono tabular-nums text-xs text-[#5C94FF]">
              Etapa 2
            </span>
            <h3 className="text-sm font-semibold text-[#F2F4F8]">
              Confirmação visível em E
            </h3>
            <p className="text-sm text-[#9AA5B8] leading-relaxed">
              O sistema exibe a janela oficial (`getDisplayMedia` no navegador /
              `MediaProjection` no APK Capacitor) antes de transmitir.
            </p>
          </li>

          <li className="space-y-1.5">
            <span className="font-mono tabular-nums text-xs text-[#5C94FF]">
              Etapa 3
            </span>
            <h3 className="text-sm font-semibold text-[#F2F4F8]">
              Controle para encerrar
            </h3>
            <p className="text-sm text-[#9AA5B8] leading-relaxed">
              Durante toda a transmissão, o indicador permanece visível e ambos
              os aparelhos podem encerrar imediatamente.
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}
