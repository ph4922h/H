import { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`flex items-center justify-center gap-2 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-[#F2F4F8] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact
            ? 'min-h-[40px] px-3 py-1.5 text-xs'
            : 'min-h-[44px] px-4 py-2.5 text-sm'
        }`}
      >
        <Download className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[40px] px-3 py-1.5 flex items-center gap-2 rounded-xl bg-[#171B24] border border-white/[0.1] text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#5C94FF]" aria-hidden="true" />
          <span>Instalar</span>
        </button>

        {showIOSGuide ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-[#11141B] border border-white/[0.1] p-6"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-[#F2F4F8]">
                  Adicionar à tela inicial
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar instruções"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9AA5B8] hover:text-[#F2F4F8] hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-3 text-sm text-[#A6B0C2] leading-relaxed">
                No navegador Safari, toque em <strong>Compartilhar</strong> e
                depois em <strong>Adicionar à Tela de Início</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return null;
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 lg:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-40 rounded-xl bg-[#171B24] border border-amber-400/40 px-4 py-3 flex items-center gap-3 text-xs text-[#F2F4F8] shadow-lg"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
      <span>Sem conexão com a internet. Exibindo interface em cache.</span>
    </div>
  );
}
