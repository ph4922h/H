import type {
  CallMode,
  DeviceProfiles,
  HEConnectionSnapshot,
} from '../types/heProtocol';

const STORAGE_KEY_PROFILES = 'he_family_h_profiles_v1';

export const DEFAULT_DEVICE_PROFILES: DeviceProfiles = {
  nomeDispositivoH: 'Celular H (Responsável)',
  nomeDispositivoE: 'Celular E',
  exigirConfirmacaoAntesDeLigar: true,
  notificarInicioCompartilhamento: true,
};

/**
 * Lê apenas as preferências locais salvas neste aparelho.
 * Não cria conexão nem inventa estado do celular E.
 */
export function loadDeviceProfiles(): DeviceProfiles {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PROFILES);
    if (!raw) {
      return DEFAULT_DEVICE_PROFILES;
    }
    const parsed = JSON.parse(raw) as Partial<DeviceProfiles>;
    return {
      nomeDispositivoH:
        typeof parsed.nomeDispositivoH === 'string' && parsed.nomeDispositivoH.trim()
          ? parsed.nomeDispositivoH.trim().slice(0, 40)
          : DEFAULT_DEVICE_PROFILES.nomeDispositivoH,
      nomeDispositivoE:
        typeof parsed.nomeDispositivoE === 'string' && parsed.nomeDispositivoE.trim()
          ? parsed.nomeDispositivoE.trim().slice(0, 40)
          : DEFAULT_DEVICE_PROFILES.nomeDispositivoE,
      exigirConfirmacaoAntesDeLigar:
        typeof parsed.exigirConfirmacaoAntesDeLigar === 'boolean'
          ? parsed.exigirConfirmacaoAntesDeLigar
          : DEFAULT_DEVICE_PROFILES.exigirConfirmacaoAntesDeLigar,
      notificarInicioCompartilhamento:
        typeof parsed.notificarInicioCompartilhamento === 'boolean'
          ? parsed.notificarInicioCompartilhamento
          : DEFAULT_DEVICE_PROFILES.notificarInicioCompartilhamento,
    };
  } catch {
    return DEFAULT_DEVICE_PROFILES;
  }
}

export function saveDeviceProfiles(profiles: DeviceProfiles): void {
  window.localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(profiles));
}

/**
 * Estado inicial estritamente honesto: nenhum celular E está conectado
 * e nenhum recurso (localização, câmera, microfone ou tela) está ativo.
 */
export function createInitialDisconnectedSnapshot(): HEConnectionSnapshot {
  return {
    fase: 'nao_conectado',
    dispositivoEId: null,
    modeloDispositivoE: null,
    versaoAndroidE: null,
    ultimaComunicacao: null,
    bateria: null,
    localizacao: null,
    compartilhamentoTela: 'inativo',
    chamada: {
      fase: 'indisponivel',
      modo: null,
      iniciadaEm: null,
    },
    privacidade: {
      localizacao: {
        recurso: 'localizacao',
        titulo: 'Localização',
        estado: 'inativo',
        origem: 'nenhuma',
        detalhe: 'Nenhuma coordenada sendo recebida.',
        atualizadoEm: null,
      },
      camera: {
        recurso: 'camera',
        titulo: 'Câmera',
        estado: 'inativo',
        origem: 'nenhuma',
        detalhe: 'Câmera desligada nos dois aparelhos.',
        atualizadoEm: null,
      },
      microfone: {
        recurso: 'microfone',
        titulo: 'Microfone',
        estado: 'inativo',
        origem: 'nenhuma',
        detalhe: 'Sem captura de áudio ativa.',
        atualizadoEm: null,
      },
      tela: {
        recurso: 'tela',
        titulo: 'Tela',
        estado: 'inativo',
        origem: 'nenhuma',
        detalhe: 'Nenhuma transmissão de tela em andamento.',
        atualizadoEm: null,
      },
    },
  };
}

/**
 * Interface do adaptador que será implementado quando o aplicativo E
 * e o canal de transporte (ex.: servidor de sinalização / Firebase / WebRTC)
 * estiverem integrados.
 */
export interface EConnectionAdapter {
  getSnapshot(): HEConnectionSnapshot;
  requestScreenShare(): Promise<{ ok: false; motivo: string } | { ok: true }>;
  requestCall(mode: CallMode): Promise<{ ok: false; motivo: string } | { ok: true }>;
  requestLocationRefresh(): Promise<{ ok: false; motivo: string } | { ok: true }>;
}

/**
 * Implementação inicial segura: não simula ações nem finge respostas do app E.
 */
export const disconnectedAdapter: EConnectionAdapter = {
  getSnapshot: createInitialDisconnectedSnapshot,
  async requestScreenShare() {
    return {
      ok: false,
      motivo:
        'A solicitação de tela exige que o aplicativo E esteja conectado e confirme a permissão nativa MediaProjection no Android.',
    };
  },
  async requestCall() {
    return {
      ok: false,
      motivo:
        'Chamadas de áudio e vídeo serão habilitadas assim que o pareamento real entre H e E estiver configurado.',
    };
  },
  async requestLocationRefresh() {
    return {
      ok: false,
      motivo:
        'A localização depende da conexão ativa com o aplicativo E e da autorização explícita no Android.',
    };
  },
};
