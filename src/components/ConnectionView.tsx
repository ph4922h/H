import { useState, type FormEvent, type ReactNode } from 'react';
import { Check, Link2, ShieldCheck, Smartphone } from 'lucide-react';
import {
  ANDROID_PERMISSION_SPECS,
  FUTURE_INTEGRATION_LAYERS,
} from '../config/androidPermissions';
import type {
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';

interface ConnectionViewProps {
  snapshot: HEConnectionSnapshot;
  profiles: DeviceProfiles;
  onSaveProfiles: (next: DeviceProfiles) => void;
  onOpenPrivacy: () => void;
  pairingNode?: ReactNode;
  deviceEControlsNode?: ReactNode;
}

export function ConnectionView({
  snapshot,
  profiles,
  onSaveProfiles,
  onOpenPrivacy,
  pairingNode,
  deviceEControlsNode,
}: ConnectionViewProps) {
  const [nomeH, setNomeH] = useState(profiles.nomeDispositivoH);
  const [nomeE, setNomeE] = useState(profiles.nomeDispositivoE);
  const [confirmarAntes, setConfirmarAntes] = useState(
    profiles.exigirConfirmacaoAntesDeLigar,
  );
  const [notificarInicio, setNotificarInicio] = useState(
    profiles.notificarInicioCompartilhamento,
  );
  const [salvoFeedback, setSalvoFeedback] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleanedH = nomeH.trim() || 'Celular H (Responsável)';
    const cleanedE = nomeE.trim() || 'Celular E';
    onSaveProfiles({
      nomeDispositivoH: cleanedH.slice(0, 40),
      nomeDispositivoE: cleanedE.slice(0, 40),
      exigirConfirmacaoAntesDeLigar: confirmarAntes,
      notificarInicioCompartilhamento: notificarInicio,
    });
    setSalvoFeedback(true);
    window.setTimeout(() => setSalvoFeedback(false), 2600);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8D98AD]">
            Integração futura
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F4F8] mt-1">
            Conexão com o aplicativo E
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenPrivacy}
          className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#11141B] hover:bg-[#171B24] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
          <span>Ver todas as permissões</span>
        </button>
      </header>

      {pairingNode}

      {deviceEControlsNode}

      {/* Estado atual do vínculo */}
      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#171B24] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#5C94FF]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-[#7C879C]">Este aplicativo</p>
              <h2 className="text-sm font-semibold text-[#F2F4F8] mt-0.5">
                {profiles.nomeDispositivoH}
              </h2>
              <p className="text-xs text-[#8D98AD] mt-1">
                Papel: responsável (H)
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-[#171B24] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5 text-[#7C879C]" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs text-[#7C879C]">Aparelho remoto</p>
              <h2 className="text-sm font-semibold text-[#F2F4F8] mt-0.5">
                {profiles.nomeDispositivoE}
              </h2>
              <p className="text-xs text-[#8D98AD] mt-1">
                {snapshot.fase === 'conectado'
                  ? 'Conectado via sala privada H & E'
                  : 'Aguardando pareamento entre os 2 celulares'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Preferências locais reais salvas neste aparelho */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 space-y-5"
      >
        <div>
          <h2 className="text-base font-semibold text-[#F2F4F8]">
            Identificação dos dois celulares
          </h2>
          <p className="text-sm text-[#8D98AD] mt-1">
            Estes nomes e preferências são salvos localmente neste aparelho para
            deixar a interface pronta antes do pareamento real.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="nome-h"
              className="block text-xs font-medium text-[#C5CDDC]"
            >
              Nome do celular H (responsável)
            </label>
            <input
              id="nome-h"
              type="text"
              maxLength={40}
              value={nomeH}
              onChange={(event) => setNomeH(event.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0D1017] border border-white/[0.1] text-sm text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="nome-e"
              className="block text-xs font-medium text-[#C5CDDC]"
            >
              Nome do celular E (conectado)
            </label>
            <input
              id="nome-e"
              type="text"
              maxLength={40}
              value={nomeE}
              onChange={(event) => setNomeE(event.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0D1017] border border-white/[0.1] text-sm text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <label className="flex items-start gap-3 min-h-[44px] py-1 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmarAntes}
              onChange={(event) => setConfirmarAntes(event.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#5C94FF] rounded shrink-0"
            />
            <span className="text-sm text-[#C5CDDC] leading-snug">
              Exigir confirmação extra antes de iniciar chamadas de vídeo ou
              áudio
            </span>
          </label>

          <label className="flex items-start gap-3 min-h-[44px] py-1 cursor-pointer">
            <input
              type="checkbox"
              checked={notificarInicio}
              onChange={(event) => setNotificarInicio(event.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#5C94FF] rounded shrink-0"
            />
            <span className="text-sm text-[#C5CDDC] leading-snug">
              Destacar imediatamente quando localização, câmera, microfone ou
              tela forem ativados
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-xs text-[#7AA8FF] min-h-[20px]">
            {salvoFeedback ? (
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4" aria-hidden="true" />
                Preferências salvas neste aparelho.
              </span>
            ) : null}
          </div>

          <button
            type="submit"
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
          >
            Salvar preferências
          </button>
        </div>
      </form>

      {/* Camadas preparadas para a futura conexão */}
      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#F2F4F8]">
          Estrutura preparada para conexão futura
        </h2>
        <div className="mt-4 divide-y divide-white/[0.06]">
          {FUTURE_INTEGRATION_LAYERS.map((layer) => (
            <div key={layer.id} className="py-4 first:pt-1 last:pb-0">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1.5">
                <h3 className="text-sm font-semibold text-[#E2E6EF]">
                  {layer.titulo}
                </h3>
                <span className="text-xs text-[#7C879C]">
                  {layer.statusAtual}
                </span>
              </div>
              <p className="text-sm text-[#9AA5B8] mt-1.5 leading-relaxed">
                {layer.responsabilidade}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Resumo das permissões Android */}
      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6">
        <h2 className="text-base font-semibold text-[#F2F4F8]">
          Permissões do Android previstas
        </h2>
        <div className="mt-4 divide-y divide-white/[0.06]">
          {ANDROID_PERMISSION_SPECS.map((spec) => (
            <div
              key={spec.id}
              className="py-3.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1"
            >
              <div>
                <p className="text-sm font-medium text-[#E2E6EF]">
                  {spec.titulo}
                </p>
                <p className="font-mono text-[11px] text-[#7C879C] mt-0.5 break-all">
                  {spec.permissaoAndroid}
                </p>
              </div>
              <span className="text-xs text-[#8D98AD] shrink-0">
                App {spec.aplicativoAlvo}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
