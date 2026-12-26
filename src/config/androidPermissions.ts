import type { PrivacyResourceKey } from '../types/heProtocol';

export interface AndroidPermissionSpec {
  id: string;
  recurso: PrivacyResourceKey | 'bateria' | 'notificacao';
  titulo: string;
  permissaoAndroid: string;
  aplicativoAlvo: 'E' | 'H e E';
  comoFunciona: string;
  protecaoSistema: string;
}

/**
 * Mapeamento das permissões reais e proteções nativas do Android
 * que deverão ser respeitadas na integração entre H e E.
 */
export const ANDROID_PERMISSION_SPECS: AndroidPermissionSpec[] = [
  {
    id: 'bateria',
    recurso: 'bateria',
    titulo: 'Nível de bateria',
    permissaoAndroid: 'Intent.ACTION_BATTERY_CHANGED (sem permissão sensível)',
    aplicativoAlvo: 'E',
    comoFunciona:
      'O próprio aplicativo E lê a porcentagem e o estado de carregamento via BatteryManager e envia apenas enquanto o vínculo H & E estiver ativo.',
    protecaoSistema:
      'Não acessa câmera, microfone ou arquivos. O usuário do celular E pode pausar o envio a qualquer momento.',
  },
  {
    id: 'localizacao',
    recurso: 'localizacao',
    titulo: 'Localização compartilhada',
    permissaoAndroid: 'ACCESS_COARSE_LOCATION · ACCESS_FINE_LOCATION',
    aplicativoAlvo: 'E',
    comoFunciona:
      'O compartilhamento depende da concessão explícita de localização no Android do celular E e só transmite coordenadas quando autorizado.',
    protecaoSistema:
      'O Android exibe o ícone nativo de localização na barra de status e permite revogar ou limitar para uso apenas com o app aberto.',
  },
  {
    id: 'tela',
    recurso: 'tela',
    titulo: 'Compartilhamento de tela',
    permissaoAndroid: 'MediaProjectionManager · FOREGROUND_SERVICE_MEDIA_PROJECTION',
    aplicativoAlvo: 'E',
    comoFunciona:
      'Quando H solicita a tela, E recebe um pedido e precisa confirmar manualmente no diálogo oficial do Android antes de transmitir.',
    protecaoSistema:
      'É impossível iniciar ocultamente: o sistema mostra alerta obrigatório, ícone de transmissão na barra superior e botão para interromper imediatamente.',
  },
  {
    id: 'camera',
    recurso: 'camera',
    titulo: 'Câmera em chamadas de vídeo',
    permissaoAndroid: 'android.permission.CAMERA',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Ativada exclusivamente durante chamadas de vídeo aceitas por ambos os lados, com controles visíveis para desligar a câmera.',
    protecaoSistema:
      'O Android exibe o indicador verde de câmera no canto da tela e bloqueia captura sem consentimento ativo.',
  },
  {
    id: 'microfone',
    recurso: 'microfone',
    titulo: 'Microfone em chamadas',
    permissaoAndroid: 'android.permission.RECORD_AUDIO',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Utilizado somente durante chamadas de áudio ou vídeo autorizadas, com opção imediata de silenciar em cada aparelho.',
    protecaoSistema:
      'O Android mantém o indicador de microfone visível e encerra o acesso ao finalizar a chamada.',
  },
  {
    id: 'notificacao',
    recurso: 'notificacao',
    titulo: 'Alertas de autorização e status',
    permissaoAndroid: 'POST_NOTIFICATIONS',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Mantém notificações claras sempre que um pedido de chamada, localização ou tela estiver em andamento ou for recusado.',
    protecaoSistema:
      'Garante transparência contínua nos dois celulares, evitando qualquer ação silenciosa.',
  },
];

export interface FutureIntegrationLayer {
  id: string;
  titulo: string;
  responsabilidade: string;
  statusAtual: string;
}

export const FUTURE_INTEGRATION_LAYERS: FutureIntegrationLayer[] = [
  {
    id: 'pareamento',
    titulo: 'Pareamento seguro entre H e E',
    responsabilidade:
      'Troca de código temporário ou QR Code para vincular exclusivamente os dois celulares pessoais.',
    statusAtual: 'Estrutura de tipos definida · aguardando backend',
  },
  {
    id: 'telemetria_basica',
    titulo: 'Canal de bateria e localização',
    responsabilidade:
      'Sincronização em tempo real do nível de bateria e das coordenadas autorizadas pelo aplicativo E.',
    statusAtual: 'Contrato pronto · sem dados simulados',
  },
  {
    id: 'webrtc',
    titulo: 'Sinalização para áudio, vídeo e tela',
    responsabilidade:
      'Negociação WebRTC criptografada ponta a ponta para chamadas e compartilhamento de tela via MediaProjection.',
    statusAtual: 'Aguardando integração com o app E',
  },
  {
    id: 'mapa_real',
    titulo: 'Provedor de mapa real',
    responsabilidade:
      'Renderização do mapa somente quando o provedor e a localização autorizada do dispositivo E estiverem ativos.',
    statusAtual: 'Contêiner pronto · aguardando coordenadas reais',
  },
];
