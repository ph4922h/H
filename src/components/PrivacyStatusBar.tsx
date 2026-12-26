import { Camera, MapPin, Mic, Monitor, ShieldCheck } from 'lucide-react';
import type {
  PrivacyChannelStatus,
  PrivacyResourceKey,
  SharingState,
} from '../types/heProtocol';

interface PrivacyStatusBarProps {
  privacidade: Record<PrivacyResourceKey, PrivacyChannelStatus>;
  onOpenPrivacyDetails: () => void;
  compact?: boolean;
}

const RESOURCE_ORDER: PrivacyResourceKey[] = [
  'localizacao',
  'camera',
  'microfone',
  'tela',
];

function getResourceIcon(recurso: PrivacyResourceKey) {
  switch (recurso) {
    case 'localizacao':
      return MapPin;
    case 'camera':
      return Camera;
    case 'microfone':
      return Mic;
    case 'tela':
      return Monitor;
  }
}

function getStateLabel(estado: SharingState): string {
  switch (estado) {
    case 'ativo':
      return 'Em uso';
    case 'aguardando_autorizacao_android':
      return 'Aguardando Android';
    case 'solicitado':
      return 'Solicitado';
    case 'recusado':
      return 'Recusado';
    case 'inativo':
      return 'Inativo';
  }
}

export function PrivacyStatusBar({
  privacidade,
  onOpenPrivacyDetails,
  compact = false,
}: PrivacyStatusBarProps) {
  const anyActive = RESOURCE_ORDER.some((key) => privacidade[key].estado === 'ativo');

  return (
    <section
      aria-label="Status de compartilhamento e privacidade"
      className={`rounded-2xl border bg-[#11141B] ${
        anyActive ? 'border-[#5C94FF]/40' : 'border-white/[0.08]'
      } ${compact ? 'p-4' : 'p-5'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
        <div className="flex items-center gap-2.5 min-w-0">
          <ShieldCheck
            className="w-5 h-5 shrink-0 text-[#5C94FF]"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#F2F4F8] leading-snug">
              Compartilhamento em andamento
            </h2>
            <p className="text-xs text-[#8D98AD] leading-snug mt-0.5">
              {anyActive
                ? 'Um ou mais recursos estão sendo compartilhados com consentimento.'
                : 'Nenhum acesso a localização, câmera, microfone ou tela está ativo.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenPrivacyDetails}
          className="min-h-[40px] px-3 py-2 text-xs font-medium text-[#A6B0C2] hover:text-[#F2F4F8] rounded-xl hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Ver proteções
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4">
        {RESOURCE_ORDER.map((key) => {
          const item = privacidade[key];
          const Icon = getResourceIcon(key);
          const isActive = item.estado === 'ativo';

          return (
            <div
              key={key}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-3 border transition-colors ${
                isActive
                  ? 'bg-[#5C94FF]/10 border-[#5C94FF]/35'
                  : 'bg-[#0D1017] border-white/[0.06]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-[#7AA8FF]' : 'text-[#7C879C]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#D6DCE8] truncate">
                  {item.titulo}
                </p>
                <p
                  className={`text-xs truncate mt-0.5 ${
                    isActive ? 'text-[#7AA8FF] font-medium' : 'text-[#7C879C]'
                  }`}
                >
                  {getStateLabel(item.estado)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
