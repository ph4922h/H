import { Battery, MapPin } from 'lucide-react';

interface DeviceEControlsProps {
  batterySupported: boolean;
  batterySending: boolean;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  locationSharing: boolean;
  locationStatusNote: string | null;
  onToggleBattery: () => void;
  onToggleLocation: () => void;
}

/**
 * Controles exibidos somente quando este aparelho está autenticado como E
 * dentro de uma sala pareada. Todo compartilhamento exige ação explícita.
 */
export function DeviceEControls({
  batterySupported,
  batterySending,
  batteryPercent,
  batteryCharging,
  locationSharing,
  locationStatusNote,
  onToggleBattery,
  onToggleLocation,
}: DeviceEControlsProps) {
  return (
    <section
      aria-label="Controles de compartilhamento do dispositivo E"
      className="rounded-2xl bg-[#11141B] border border-[#5C94FF]/30 p-5 sm:p-6 space-y-4"
    >
      <div>
        <p className="text-xs font-medium text-[#7AA8FF]">
          Modo dispositivo E ativo neste aparelho
        </p>
        <h2 className="text-base font-semibold text-[#F2F4F8] mt-1">
          Você controla o que é compartilhado com H
        </h2>
        <p className="text-sm text-[#9AA5B8] mt-1 leading-relaxed">
          Nada é enviado sem a sua ação. Você pode pausar bateria ou localização
          a qualquer momento.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <Battery className="w-5 h-5 text-[#A6B0C2] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#F2F4F8]">
                Enviar bateria real
              </h3>
              <p className="text-xs text-[#8D98AD] mt-1 leading-relaxed">
                {batterySupported
                  ? batterySending && batteryPercent !== null
                    ? `Enviando agora: ${batteryPercent}%${batteryCharging ? ' (carregando)' : ''}.`
                    : 'Usa a API de bateria do Android/Chrome quando autorizada.'
                  : 'Este navegador não disponibiliza leitura direta de bateria. No APK Capacitor, o BatteryManager nativo fará a leitura real.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!batterySupported}
            onClick={onToggleBattery}
            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              batterySending
                ? 'bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10]'
                : 'bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-[#F2F4F8]'
            }`}
          >
            {batterySending ? 'Pausar envio de bateria' : 'Ativar envio de bateria'}
          </button>
        </div>

        <div className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3">
            <MapPin className="w-5 h-5 text-[#A6B0C2] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#F2F4F8]">
                Compartilhar localização
              </h3>
              <p className="text-xs text-[#8D98AD] mt-1 leading-relaxed">
                {locationSharing
                  ? 'Compartilhando sua posição real com H. O navegador/Android exibe o indicador ativo.'
                  : 'Ao ativar, o Android solicitará permissão explícita de localização.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLocation}
            className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              locationSharing
                ? 'bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10]'
                : 'bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-[#F2F4F8]'
            }`}
          >
            {locationSharing ? 'Parar localização' : 'Compartilhar localização agora'}
          </button>
        </div>
      </div>

      {locationStatusNote ? (
        <p className="text-xs text-amber-300">{locationStatusNote}</p>
      ) : null}
    </section>
  );
}
