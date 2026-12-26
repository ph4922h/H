import { Link2, MapPin, ShieldCheck } from 'lucide-react';
import type {
  AppSection,
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';
import { LiveLeafletMap } from './LiveLeafletMap';

interface MapViewProps {
  snapshot: HEConnectionSnapshot;
  profiles: DeviceProfiles;
  onNavigate: (section: AppSection) => void;
  onOpenPrivacy: () => void;
}

export function MapView({
  snapshot,
  profiles,
  onNavigate,
  onOpenPrivacy,
}: MapViewProps) {
  const location = snapshot.localizacao;

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8D98AD]">Localização</p>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F4F8] mt-1">
            Mapa compartilhado
          </h1>
        </div>
        <button
          type="button"
          onClick={onOpenPrivacy}
          className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[#11141B] hover:bg-[#171B24] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
          <span>Permissão de localização</span>
        </button>
      </header>

      {/* Mapa real OpenStreetMap quando há coordenadas autorizadas de E */}
      <section
        aria-label="Área do mapa de localização"
        className="rounded-2xl border border-white/[0.08] overflow-hidden bg-[#11141B]"
      >
        {location ? (
          <LiveLeafletMap
            lat={location.latitude}
            lng={location.longitude}
            accuracyMeters={location.precisaoMetros}
            label={profiles.nomeDispositivoE}
          />
        ) : (
          <div className="map-grid-pattern min-h-[340px] sm:min-h-[420px] flex flex-col items-center justify-center p-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#151923] border border-white/[0.1] flex items-center justify-center mb-4">
              <MapPin className="w-5 h-5 text-[#8D98AD]" aria-hidden="true" />
            </div>

            <div className="max-w-md space-y-2">
              <h2 className="text-lg font-semibold text-[#F2F4F8]">
                Nenhuma localização disponível
              </h2>
              <p className="text-sm text-[#9AA5B8] leading-relaxed">
                O mapa gratuito (OpenStreetMap) aparecerá com a posição real
                somente quando {profiles.nomeDispositivoE} estiver pareado e
                ativar o compartilhamento de localização no Android.
              </p>
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => onNavigate('conexao')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Ir para conexão</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="px-5 sm:px-6 py-4 border-t border-white/[0.08] bg-[#0D1016] grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-[#7C879C]">Estado atual</p>
            <p className="text-sm font-medium text-[#D6DCE8] mt-1">
              {location ? 'Compartilhamento ativo' : 'Inativo'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7C879C]">Última atualização</p>
            <p className="font-mono tabular-nums text-sm text-[#D6DCE8] mt-1">
              {location ? location.atualizadoEm : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#7C879C]">Precisão</p>
            <p className="font-mono tabular-nums text-sm text-[#D6DCE8] mt-1">
              {location ? `${Math.round(location.precisaoMetros)} m` : '—'}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-[#F2F4F8]">
          Como o compartilhamento funciona
        </h2>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-5 text-sm text-[#9AA5B8] leading-relaxed">
          <div>
            <p className="text-xs font-medium text-[#C5CDDC] mb-1">
              01. Permissão no app E
            </p>
            <p>
              O celular {profiles.nomeDispositivoE} solicita permissão explícita
              de localização através da janela oficial do Android ou navegador.
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#C5CDDC] mb-1">
              02. OpenStreetMap gratuito
            </p>
            <p>
              Mapa sem necessidade de chave paga nem cartão, centralizando apenas
              quando há coordenadas reais autorizadas.
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-[#C5CDDC] mb-1">
              03. Sem simulação
            </p>
            <p>
              Nenhum marcador ou endereço fictício é exibido enquanto o
              compartilhamento estiver pausado ou desconectado.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
