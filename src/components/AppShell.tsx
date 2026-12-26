import type { ReactNode } from 'react';
import {
  Home,
  Link2,
  MapPin,
  Monitor,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppSection,
  PrivacyChannelStatus,
  PrivacyResourceKey,
} from '../types/heProtocol';
import { OfflineBanner, PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  onOpenPrivacy: () => void;
  privacidade: Record<PrivacyResourceKey, PrivacyChannelStatus>;
  nomeDispositivoE: string;
  isConnected: boolean;
  children: ReactNode;
}

const NAV_ITEMS: { id: AppSection; label: string; icon: typeof Home }[] = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'mapa', label: 'Mapa', icon: MapPin },
  { id: 'chamadas', label: 'Chamadas', icon: Phone },
  { id: 'tela', label: 'Tela', icon: Monitor },
  { id: 'conexao', label: 'Conexão', icon: Link2 },
];

export function AppShell({
  activeSection,
  onSelectSection,
  onOpenPrivacy,
  privacidade,
  nomeDispositivoE,
  isConnected,
  children,
}: AppShellProps) {
  const activeCount = (Object.keys(privacidade) as PrivacyResourceKey[]).filter(
    (key) => privacidade[key].estado === 'ativo',
  ).length;

  return (
    <div className="min-h-dvh bg-[#0A0C10] text-[#F2F4F8] flex flex-col lg:flex-row">
      {/* Navegação lateral para desktop / tablets grandes */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-white/[0.07] bg-[#0D1016] lg:sticky lg:top-0 lg:h-dvh">
        <div className="px-6 pt-7 pb-6 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={() => onSelectSection('inicio')}
            className="flex items-center gap-3.5 text-left group cursor-pointer"
          >
            <span className="w-10 h-10 rounded-xl bg-[#171B24] border border-white/[0.1] flex items-center justify-center text-lg font-bold tracking-tight text-[#F2F4F8] shrink-0">
              H
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[#F2F4F8] truncate">
                H &amp; E
              </span>
              <span className="block text-xs text-[#7C879C] truncate mt-0.5">
                App do responsável
              </span>
            </span>
          </button>
        </div>

        <nav aria-label="Navegação principal" className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#171B24] text-[#F2F4F8] border border-white/[0.09]'
                    : 'text-[#9AA5B8] hover:text-[#F2F4F8] hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-[#5C94FF]' : 'text-[#7C879C]'
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/[0.06] space-y-3">
          <PWAInstallButton />
          <div className="px-2">
            <p className="text-xs font-medium text-[#A6B0C2] truncate">
              {nomeDispositivoE}
            </p>
            <p className="text-xs text-[#7C879C] mt-0.5">
              {isConnected ? 'Conectado' : 'Não conectado'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPrivacy}
            className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#11141B] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] hover:border-white/[0.14] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#5C94FF]" aria-hidden="true" />
              <span className="truncate">
                {activeCount > 0 ? `${activeCount} ativo(s)` : 'Sem compartilhamentos'}
              </span>
            </span>
          </button>
        </div>
      </aside>

      {/* Coluna principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar móvel compacta (56px) */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-4 flex items-center justify-between gap-4 bg-[#0A0C10]/92 backdrop-blur-md border-b border-white/[0.07]">
          <button
            type="button"
            onClick={() => onSelectSection('inicio')}
            className="flex items-center gap-2.5 min-h-[44px] whitespace-nowrap shrink-0 cursor-pointer"
            aria-label="H — Sistema familiar H & E, ir para início"
          >
            <span className="w-8 h-8 rounded-lg bg-[#171B24] border border-white/[0.1] flex items-center justify-center text-sm font-bold text-[#F2F4F8] shrink-0">
              H
            </span>
            <span className="text-sm font-semibold text-[#F2F4F8]">H &amp; E</span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="min-h-[44px] px-3 flex items-center gap-2 text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] rounded-xl hover:bg-white/[0.05] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#5C94FF] shrink-0" aria-hidden="true" />
              <span>Privacidade</span>
            </button>
          </div>
        </header>

        {/* Conteúdo */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-6 pb-24 lg:py-10">
          {children}
        </main>

        {/* Barra de abas inferior no celular (64px) */}
        <nav
          aria-label="Navegação inferior"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#0D1016]/95 backdrop-blur-md border-t border-white/[0.08] pb-safe"
        >
          <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#5C94FF]'
                      : 'text-[#828DA2] hover:text-[#D6DCE8]'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={isActive ? 2.2 : 1.8} aria-hidden="true" />
                  <span className="text-[11px] font-medium leading-none tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
      <OfflineBanner />
    </div>
  );
}
