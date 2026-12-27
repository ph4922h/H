import { useEffect } from 'react';
import { ArrowLeft, MapPin, ShieldAlert } from 'lucide-react';
import type { LocationStatusSummary } from '../lib/connectionState';
import { formatFirestoreTimestamp } from '../services/roomService';
import { LiveLeafletMap } from './LiveLeafletMap';

interface LocationScreenProps {
  peerLabel: string;
  location: LocationStatusSummary;
  onBack: () => void;
}

export function LocationScreen({
  peerLabel,
  location,
  onBack,
}: LocationScreenProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const hasMapCoordinates =
    (location.kind === 'current' || location.kind === 'stale') &&
    location.lat !== null &&
    location.lng !== null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Localização do aparelho E"
      className="fixed inset-0 z-50 bg-[#0A0C10] text-[#F2F4F8] flex flex-col overflow-hidden"
    >
      {/* Botão voltar alinhado exatamente na mesma altura dos demais viewers */}
      <button
        type="button"
        onClick={onBack}
        aria-label="Voltar"
        title="Voltar"
        style={{ top: 'max(2.25rem, calc(env(safe-area-inset-top) + 1rem))' }}
        className="fixed left-4 z-20 min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-5 h-5" aria-hidden="true" />
      </button>

      {hasMapCoordinates ? (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 min-h-0 map-grid-pattern">
            <LiveLeafletMap
              lat={location.lat!}
              lng={location.lng!}
              accuracyMeters={location.accuracyMeters}
              label={peerLabel}
              className="w-full h-full"
            />
          </div>

          <section
            aria-label="Detalhes da localização"
            className="shrink-0 bg-[#11141B] border-t border-white/[0.08] px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  location.kind === 'current'
                    ? 'text-emerald-400'
                    : 'text-amber-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    location.kind === 'current'
                      ? 'bg-emerald-400'
                      : 'bg-amber-300'
                  }`}
                  aria-hidden="true"
                />
                <span>{location.label}</span>
              </span>

              <span className="font-mono tabular-nums text-[11px] text-[#9AA5B8]">
                {formatFirestoreTimestamp(location.updatedAt)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#C5CDDC]">
              <span className="font-mono tabular-nums">
                {location.lat!.toFixed(6)}, {location.lng!.toFixed(6)}
              </span>
              <span className="font-mono tabular-nums text-[#9AA5B8]">
                {location.accuracyMeters !== null
                  ? `Precisão ±${Math.round(location.accuracyMeters)} m`
                  : 'Precisão não informada'}
              </span>
            </div>

            {location.kind === 'stale' ? (
              <p className="text-[11px] text-amber-300/90 leading-relaxed">
                {location.detail}
              </p>
            ) : null}
          </section>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-2xl bg-[#11141B] border border-white/[0.08] p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-xl bg-[#171B24] border border-white/[0.08] flex items-center justify-center mx-auto">
              {location.kind === 'sharing_disabled' ? (
                <ShieldAlert className="w-5 h-5 text-amber-300" aria-hidden="true" />
              ) : (
                <MapPin className="w-5 h-5 text-[#7C879C]" aria-hidden="true" />
              )}
            </div>
            <h2 className="text-sm font-semibold text-[#F2F4F8]">
              {location.label}
            </h2>
            <p className="text-xs text-[#9AA5B8] leading-relaxed">
              {location.detail}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
