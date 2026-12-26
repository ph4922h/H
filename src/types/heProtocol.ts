/**
 * Contratos de protocolo do sistema familiar H & E.
 *
 * Estes tipos definem a comunicação futura entre o aplicativo H (responsável)
 * e o aplicativo E (celular Android conectado), sempre exigindo autorização
 * explícita e visível no próprio Android.
 */

export type AppSection = 'inicio' | 'mapa' | 'chamadas' | 'tela' | 'conexao';

export type ConnectionPhase =
  | 'nao_conectado'
  | 'aguardando_pareamento'
  | 'conectando'
  | 'conectado'
  | 'erro';

export type SharingState =
  | 'inativo'
  | 'solicitado'
  | 'aguardando_autorizacao_android'
  | 'ativo'
  | 'recusado';

export type CallMode = 'audio' | 'video';

export type CallPhase =
  | 'indisponivel'
  | 'pronto'
  | 'solicitando_permissao'
  | 'chamando'
  | 'em_chamada'
  | 'recusada'
  | 'encerrada';

export type PrivacyResourceKey = 'localizacao' | 'camera' | 'microfone' | 'tela';

export interface BatterySnapshot {
  /** Porcentagem real de 0 a 100 recebida do aplicativo E */
  percentual: number;
  carregando: boolean;
  economiaAtiva: boolean;
  /** Timestamp ISO 8601 da última leitura enviada pelo dispositivo E */
  atualizadoEm: string;
}

export interface LocationSnapshot {
  latitude: number;
  longitude: number;
  precisaoMetros: number;
  /** Origem da permissão confirmada pelo Android em E */
  modoPermissao: 'somente_em_uso' | 'segundo_plano_autorizado';
  atualizadoEm: string;
}

export interface PrivacyChannelStatus {
  recurso: PrivacyResourceKey;
  titulo: string;
  estado: SharingState;
  origem: 'nenhuma' | 'app_h' | 'app_e';
  detalhe: string;
  atualizadoEm: string | null;
}

export interface DeviceProfiles {
  nomeDispositivoH: string;
  nomeDispositivoE: string;
  exigirConfirmacaoAntesDeLigar: boolean;
  notificarInicioCompartilhamento: boolean;
}

export interface HEConnectionSnapshot {
  fase: ConnectionPhase;
  dispositivoEId: string | null;
  modeloDispositivoE: string | null;
  versaoAndroidE: string | null;
  ultimaComunicacao: string | null;
  bateria: BatterySnapshot | null;
  localizacao: LocationSnapshot | null;
  compartilhamentoTela: SharingState;
  chamada: {
    fase: CallPhase;
    modo: CallMode | null;
    iniciadaEm: string | null;
  };
  privacidade: Record<PrivacyResourceKey, PrivacyChannelStatus>;
}
