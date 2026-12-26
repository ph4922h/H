import type { PrivacyResourceKey } from '../types/heProtocol';

export interface AndroidPermissionSpec {
  id: string;
  recurso: PrivacyResourceKey | 'bateria' | 'notificacao' | 'rede';
  titulo: string;
  permissaoAndroid: string;
  aplicativoAlvo: 'E' | 'H e E';
  comoFunciona: string;
  protecaoSistema: string;
}

/**
 * Mapeamento das permissões reais e proteções nativas do Android
 * para o sistema familiar H & E.
 */
export const ANDROID_PERMISSION_SPECS: AndroidPermissionSpec[] = [
  {
    id: 'rede',
    recurso: 'rede',
    titulo: 'Rede e sinalização segura',
    permissaoAndroid: 'INTERNET · ACCESS_NETWORK_STATE',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Permite login Google, vínculo no Firestore e negociação WebRTC entre H e E.',
    protecaoSistema:
      'Todo tráfego usa HTTPS/TLS e WebRTC criptografado (DTLS-SRTP) entre os dois aparelhos pareados.',
  },
  {
    id: 'bateria',
    recurso: 'bateria',
    titulo: 'Nível de bateria',
    permissaoAndroid: 'Intent.ACTION_BATTERY_CHANGED (sem permissão sensível)',
    aplicativoAlvo: 'E',
    comoFunciona:
      'O aplicativo E lê a porcentagem e o carregamento via BatteryManager e envia para state/telemetry enquanto o vínculo H & E estiver ativo.',
    protecaoSistema:
      'Não acessa câmera, microfone ou arquivos. O envio pode ser interrompido a qualquer momento no aparelho E.',
  },
  {
    id: 'localizacao',
    recurso: 'localizacao',
    titulo: 'Localização compartilhada',
    permissaoAndroid: 'ACCESS_COARSE_LOCATION · ACCESS_FINE_LOCATION',
    aplicativoAlvo: 'E',
    comoFunciona:
      'Depende de concessão explícita no Android do celular E e só transmite coordenadas quando autorizado.',
    protecaoSistema:
      'O Android exibe o ícone nativo de localização e permite revogar a permissão a qualquer momento.',
  },
  {
    id: 'tela',
    recurso: 'tela',
    titulo: 'Compartilhamento de tela',
    permissaoAndroid: 'MediaProjectionManager · FOREGROUND_SERVICE_MEDIA_PROJECTION',
    aplicativoAlvo: 'E',
    comoFunciona:
      'Quando H solicita a tela, E exibe confirmação própria e depois o diálogo oficial do Android antes de cada sessão.',
    protecaoSistema:
      'O Android não permite reutilizar MediaProjection sem nova confirmação visível e mantém notificação ativa com botão para parar.',
  },
  {
    id: 'camera',
    recurso: 'camera',
    titulo: 'Câmera em chamadas de vídeo',
    permissaoAndroid: 'android.permission.CAMERA · FOREGROUND_SERVICE_CAMERA (em E)',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Em H, o modo "Ver câmera de E" não liga a câmera local; apenas "Chamada de vídeo (duas vias)" usa a câmera de H. Em E, a câmera só abre após aceite explícito.',
    protecaoSistema:
      'O Android exibe o indicador verde de câmera na barra superior e bloqueia captura oculta.',
  },
  {
    id: 'microfone',
    recurso: 'microfone',
    titulo: 'Microfone em chamadas',
    permissaoAndroid: 'android.permission.RECORD_AUDIO · MODIFY_AUDIO_SETTINGS · FOREGROUND_SERVICE_MICROPHONE (em E)',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Em H, "Ouvir microfone de E" recebe áudio sem ativar o microfone local. No modo duas vias, ambos usam microfone mediante consentimento.',
    protecaoSistema:
      'O Android mantém o indicador de microfone visível e encerra o acesso ao finalizar a chamada.',
  },
  {
    id: 'notificacao',
    recurso: 'notificacao',
    titulo: 'Alertas visíveis e notificações',
    permissaoAndroid: 'POST_NOTIFICATIONS (Android 13+)',
    aplicativoAlvo: 'H e E',
    comoFunciona:
      'Mantém notificações claras em H sobre avisos enviados por E e garante notificação persistente no E durante qualquer transmissão ativa.',
    protecaoSistema:
      'Garante transparência contínua nos dois celulares, evitando ações silenciosas.',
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
      'Vínculo privado via código temporário no Firestore para exatamente dois aparelhos (hostUid/guestUid).',
    statusAtual: 'Pronto no H · E vincula sala mas ainda não observa desvinculação',
  },
  {
    id: 'mensagens',
    titulo: 'Mensagens na tela',
    responsabilidade:
      'Envio e confirmação via rooms/{roomCode}/signals/message.',
    statusAtual: 'Pronto no H · aguardando listener e UI de OK no E',
  },
  {
    id: 'webrtc',
    titulo: 'Sinalização WebRTC (áudio, vídeo e tela)',
    responsabilidade:
      'Negociação WebRTC criptografada via signals/call, signals/screen e subcoleção candidates.',
    statusAtual: 'Pronto no H (com fila ICE e monitoramento de estado) · aguardando implementação WebRTC no E',
  },
  {
    id: 'telemetria_basica',
    titulo: 'Canal de bateria, Wi-Fi e localização',
    responsabilidade:
      'Sincronização em tempo real enviada pelo dispositivo E em state/telemetry.',
    statusAtual: 'Leitura pronta no H · aguardando envio pelo E',
  },
];
