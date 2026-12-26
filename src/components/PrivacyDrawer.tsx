import { useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { ANDROID_PERMISSION_SPECS } from '../config/androidPermissions';

interface PrivacyDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyDrawer({ open, onClose }: PrivacyDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-drawer-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[86dvh] bg-[#11141B] border border-white/[0.1] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-3 pb-1">
          <div className="w-10 h-1 rounded-full bg-white/20" aria-hidden="true" />
        </div>

        <div className="flex items-start justify-between gap-4 px-5 sm:px-6 pt-4 pb-4 border-b border-white/[0.08]">
          <div className="flex items-start gap-3 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#5C94FF] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2
                id="privacy-drawer-title"
                className="text-base font-semibold text-[#F2F4F8]"
              >
                Proteções de privacidade do sistema H &amp; E
              </h2>
              <p className="text-xs text-[#8D98AD] mt-1 leading-relaxed">
                Nenhum recurso funciona de forma escondida. Todas as permissões dependem de autorização visível no Android.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel de privacidade"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#9AA5B8] hover:text-[#F2F4F8] hover:bg-white/[0.06] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {ANDROID_PERMISSION_SPECS.map((spec) => (
            <div
              key={spec.id}
              className="pb-5 border-b border-white/[0.06] last:border-b-0 last:pb-0"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#F2F4F8]">
                  {spec.titulo}
                </h3>
                <span className="text-xs text-[#7C879C]">
                  Aplicativo {spec.aplicativoAlvo}
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#7AA8FF] mt-1.5 break-all">
                {spec.permissaoAndroid}
              </p>
              <p className="text-sm text-[#A6B0C2] mt-2 leading-relaxed">
                {spec.comoFunciona}
              </p>
              <p className="text-xs text-[#828DA2] mt-2 leading-relaxed">
                Proteção do Android: {spec.protecaoSistema}
              </p>
            </div>
          ))}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-white/[0.08] bg-[#0D1016] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}
