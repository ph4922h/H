import type { ReactNode } from 'react';
import {
  ArrowRight,
  Battery,
  Link2,
  MapPin,
  Monitor,
  Phone,
  Smartphone,
  Video,
} from 'lucide-react';
import type {
  AppSection,
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';
import { PrivacyStatusBar } from './PrivacyStatusBar';

interface HomeViewProps {
  snapshot: HEConnectionSnapshot;
  profiles: DeviceProfiles;
  onNavigate: (section: AppSection) => void;
  onOpenPrivacy: () => void;
  deviceEControlsNode?: ReactNode;
}

export function HomeView({
  snapshot,
  profiles,
  onNavigate,
  onOpenPrivacy,
  deviceEControlsNode,
}: HomeViewProps) {
  const isConnected = snapshot.fase === 'conectado';

  return (
    <div className="space-y-6 lg:space-y-8">
      {/* Cabeçalho da tela inicial */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#8D98AD]">
            Sistema familiar H &amp; E
          </p>
          <h1
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F2F4F8] mt-1"
            style={{ textWrap: 'balance' }}
          >
            Painel de {profiles.nomeDispositivoH}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('conexao')}
          className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Preparar conexão</span>
        </button>
      </header>

      {/* Bloco principal: estado honesto do vínculo H & E */}
      <section
        aria-label="Estado da conexão com o aplicativo E"
        className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#171B24] border border-white/[0.08] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#8D98AD]">
                <span className="font-medium text-[#C5CDDC]">
                  {profiles.nomeDispositivoE}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isConnected ? 'Conectado' : 'Aguardando pareamento'}</span>
              </div>
              <h2 className="text-lg font-semibold text-[#F2F4F8] mt-1">
                {isConnected
                  ? 'Dispositivo E conectado'
                  : 'Nenhum celular E conectado ainda'}
              </h2>
              <p className="text-sm text-[#9AA5B8] mt-1.5 leading-relaxed max-w-2xl">
                Esta interface mostra somente dados reais. Bateria, localização,
                chamadas e tela permanecerão vazios até que os dois celulares
                Android sejam pareados com autorização explícita.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('conexao')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-sm font-medium text-[#F2F4F8] flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Detalhes do vínculo</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Indicador claro e permanente de recursos compartilhados */}
      <PrivacyStatusBar
        privacidade={snapshot.privacidade}
        onOpenPrivacyDetails={onOpenPrivacy}
      />

      {deviceEControlsNode}

      {/* Grade de cartões das funções */}
      <section aria-label="Funções do aplicativo H" className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-base font-semibold text-[#F2F4F8]">
            Funções principais
          </h2>
          <p className="text-xs text-[#7C879C]">
            4 módulos preparados para o app E
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
          {/* Cartão 1: Bateria do celular E */}
          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center shrink-0">
                    <Battery className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-[#F2F4F8]">
                      Bateria
                    </h3>
                    <p className="text-xs text-[#7C879C] truncate">
                      {profiles.nomeDispositivoE}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-[#7C879C] whitespace-nowrap shrink-0">
                  {snapshot.bateria ? 'Atualizado' : 'Sem leitura'}
                </span>
              </div>

              <div className="mt-6 flex items-baseline gap-2">
                <span className="font-mono tabular-nums text-4xl font-medium tracking-tight text-[#6C778D]">
                  {snapshot.bateria ? `${snapshot.bateria.percentual}%` : '-- %'}
                </span>
                <span className="text-xs text-[#7C879C]">
                  {snapshot.bateria
                    ? snapshot.bateria.carregando
                      ? 'Carregando'
                      : 'Em uso'
                    : 'Aguardando sinal de E'}
                </span>
              </div>

              {/* Barra vazia honesta sem simular porcentagem */}
              <div
                className="mt-4 h-2 w-full rounded-full bg-[#1B202B] overflow-hidden"
                role="progressbar"
                aria-label="Nível de bateria do celular E"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={snapshot.bateria ? snapshot.bateria.percentual : undefined}
              >
                {snapshot.bateria ? (
                  <div
                    className="h-full rounded-full bg-[#5C94FF]"
                    style={{ width: `${snapshot.bateria.percentual}%` }}
                  />
                ) : null}
              </div>

              <p className="text-sm text-[#9AA5B8] mt-4 leading-relaxed">
                A porcentagem e o estado de carregamento serão lidos pelo
                aplicativo E e atualizados aqui após o pareamento.
              </p>
            </div>

            <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#7C879C]">
                Permissão sensível não necessária
              </span>
              <button
                type="button"
                onClick={() => onNavigate('conexao')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] rounded-lg hover:bg-white/[0.05] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Ver conexão</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>

          {/* Cartão 2: Localização no mapa */}
          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center shrink-0">
                    <MapPin className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-[#F2F4F8]">
                      Localização no mapa
                    </h3>
                    <p className="text-xs text-[#7C879C] truncate">
                      Compartilhada por E
                    </p>
                  </div>
                </div>
                <span className="text-xs text-[#7C879C] whitespace-nowrap shrink-0">
                  {snapshot.localizacao ? 'Em uso' : 'Inativo'}
                </span>
              </div>

              <div className="mt-5 h-24 rounded-xl border border-white/[0.06] map-grid-pattern flex items-center justify-center px-4 text-center">
                <p className="text-xs text-[#8D98AD]">
                  {snapshot.localizacao
                    ? `Posição recebida · precisão ${Math.round(snapshot.localizacao.precisaoMetros)} m`
                    : 'Nenhuma localização compartilhada no momento'}
                </p>
              </div>

              <p className="text-sm text-[#9AA5B8] mt-4 leading-relaxed">
                O mapa exibirá apenas a posição real autorizada no Android do
                celular E, com ícone visível na barra do sistema.
              </p>
            </div>

            <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#7C879C]">
                Exige permissão de localização
              </span>
              <button
                type="button"
                onClick={() => onNavigate('mapa')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] rounded-lg hover:bg-white/[0.05] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Abrir mapa</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>

          {/* Cartão 3: Compartilhamento de tela */}
          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center shrink-0">
                    <Monitor className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-[#F2F4F8]">
                      Compartilhamento de tela
                    </h3>
                    <p className="text-xs text-[#7C879C] truncate">
                      Pedido sob demanda
                    </p>
                  </div>
                </div>
                <span className="text-xs text-[#7C879C] whitespace-nowrap shrink-0">
                  {snapshot.compartilhamentoTela === 'ativo'
                    ? 'Em uso'
                    : snapshot.compartilhamentoTela === 'solicitado'
                      ? 'Solicitado'
                      : 'Inativo'}
                </span>
              </div>

              <p className="text-sm text-[#9AA5B8] mt-5 leading-relaxed">
                Quando o app E estiver conectado, você poderá enviar um pedido
                de tela. O Android sempre exige confirmação visível em E antes
                de iniciar a transmissão.
              </p>
            </div>

            <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#7C879C]">
                Confirmação obrigatória em E
              </span>
              <button
                type="button"
                onClick={() => onNavigate('tela')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] rounded-lg hover:bg-white/[0.05] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Ver tela</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>

          {/* Cartão 4: Chamadas de vídeo e áudio */}
          <article className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#171B24] flex items-center justify-center shrink-0">
                    <Video className="w-5 h-5 text-[#A6B0C2]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-[#F2F4F8]">
                      Chamadas de vídeo e áudio
                    </h3>
                    <p className="text-xs text-[#7C879C] truncate">
                      Entre H e E
                    </p>
                  </div>
                </div>
                <span className="text-xs text-[#7C879C] whitespace-nowrap shrink-0">
                  {isConnected ? 'Pronto' : 'Indisponível'}
                </span>
              </div>

              <p className="text-sm text-[#9AA5B8] mt-5 leading-relaxed">
                Chamadas diretas entre os dois celulares, com câmera e microfone
                liberados somente após aceitação visível em ambos os aparelhos.
              </p>

              <div className="mt-4 flex items-center gap-4 text-xs text-[#8D98AD]">
                <span className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#7C879C]" aria-hidden="true" />
                  <span>Áudio</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-[#7C879C]" aria-hidden="true" />
                  <span>Vídeo</span>
                </span>
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#7C879C]">
                Requer pareamento ativo
              </span>
              <button
                type="button"
                onClick={() => onNavigate('chamadas')}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-[#C5CDDC] hover:text-[#F2F4F8] rounded-lg hover:bg-white/[0.05] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Abrir chamadas</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
