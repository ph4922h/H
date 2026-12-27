# Contrato Técnico H ↔ E (Para implementação futura no app E `br.familia.e`)

Este documento descreve **exatamente** o protocolo implementado no aplicativo **H** (`br.familia.he`), totalmente compatível com as regras atuais do Firestore (`firestore.rules` do repositório H).

> **Projeto Firebase compartilhado:** `burnished-thinker-n4flp`  
> **Firestore Database ID:** `ai-studio-hhe-2dc1da6b-5ef4-4862-aba7-8382c109d399`  
> **Regra de ouro:** não publique o `firestore.rules` legado do repositório E (`devices/{userId}`), pois isso bloquearia o funcionamento de H e E.

---

## 1. Regras obrigatórias de consentimento e transparência (Android)

Nenhuma mídia (câmera, microfone ou tela) pode ser capturada de forma oculta:

- Sempre exibir diálogo/tela explícita com botões **Permitir** e **Recusar** no aparelho E ao receber pedido em `signals/call` ou `signals/screen` (inclusive quando E estiver na `LockedScreen`).
- Usar **`ForegroundService`** com notificação persistente contendo botão **Parar / Encerrar** durante qualquer captura ativa:
  - Tela: `foregroundServiceType="mediaProjection"` + `FOREGROUND_SERVICE_MEDIA_PROJECTION`
  - Câmera: `foregroundServiceType="camera"` + `FOREGROUND_SERVICE_CAMERA`
  - Microfone: `foregroundServiceType="microphone"` + `FOREGROUND_SERVICE_MICROPHONE`
- **`MediaProjection`** (transmissão de tela) **deve ser solicitado novamente via diálogo oficial do Android a cada nova sessão** — não é permitido reutilizar permissão antiga salva em `SharedPreferences`.
- Atualizar `syncSystemPermissionsOnResume()` em E para **remover** permissões locais caso o usuário as revogue nos ajustes do Android.

---

## 2. Pareamento e desvinculação

### Coleções usadas
- `users/{uid}`
  - `uid`: string (igual ao ID do documento)
  - `displayName`: string (1–40 chars)
  - `role`: `'H' | 'E'`
  - `roomId`: string (`6–32` chars) ou `null`
  - `updatedAt`: `FieldValue.serverTimestamp()`
- `rooms/{roomCode}`
  - `roomCode`: string (igual ao ID do documento)
  - `hostUid`, `hostName`: preenchidos por H
  - `guestUid`, `guestName`: preenchidos por E ao parear (`status: 'paired'`)
  - `status`: `'waiting' | 'paired'`
  - `createdAt`, `updatedAt`: timestamps

### O que E precisa implementar
- Manter `addSnapshotListener` em `rooms/{roomCode}` após entrar na sala.
- Se `guestUid == null` ou `status == 'waiting'` (ou documento excluído), encerrar qualquer serviço ativo de mídia, limpar `room_id` local e retornar ao onboarding.
- Ao desvincular pelo próprio E, limpar `signals/*`, `state/telemetry` e `candidates/*` **antes** de zerar `guestUid` (conforme `isRoomMember(roomId)` em `firestore.rules`).

---

## 3. Mensagens na tela (`rooms/{roomCode}/signals/message`)

### Schema (`firestore.rules` L112–124)
```json
{
  "type": "screen_message",
  "status": "ringing",
  "fromUid": "<H_UID>",
  "toUid": "<E_UID>",
  "messageText": "Texto até 280 caracteres",
  "offerSdp": null,
  "answerSdp": null,
  "updatedAt": "<serverTimestamp>"
}
```
- Limites: `messageText.length <= 280`.
- Status possíveis: `idle | ringing | accepted | rejected | ended`.

### Fluxo esperado no E
1. Escutar `rooms/{roomCode}/signals/message` com `addSnapshotListener`.
2. Quando `type == "screen_message"`, `status == "ringing"`, `toUid == currentUser.uid` e `messageText` não vazio:
   - Exibir modal em destaque por cima da tela atual (incluindo `LockedScreen`).
3. Quando o usuário tocar em **OK**:
   - Atualizar o documento mantendo os demais campos e alterando `status = "ended"` + `updatedAt = FieldValue.serverTimestamp()`.
4. O app H exibirá automaticamente `"Confirmada / encerrada"`.
5. Se H cancelar antes da leitura, `status` mudará para `"ended"` — E deve fechar o modal caso esteja aberto.

---

## 4. Microfone e Câmera (`rooms/{roomCode}/signals/call`)

### Schema (`firestore.rules` L112–134)
```json
{
  "type": "audio_call" | "video_call",
  "status": "ringing" | "accepted" | "rejected" | "ended",
  "fromUid": "<H_UID>",
  "toUid": "<E_UID>",
  "messageText": null,
  "offerSdp": "<SDP <= 16000 chars>",
  "answerSdp": "<SDP <= 16000 chars ou null>",
  "updatedAt": "<serverTimestamp>"
}
```
### Subcoleção de ICE Candidates (`rooms/{roomCode}/signals/call/candidates/{autoId}`)
```json
{
  "fromUid": "<UID do remetente>",
  "candidate": "<string 1..2048 chars>",
  "sdpMid": "<string <= 64 chars ou null>",
  "sdpMLineIndex": 0,
  "createdAt": "<serverTimestamp>"
}
```

### Modos de direção enviados por H (dentro de `offerSdp`)
H suporta dois modos explícitos:
- **Só receber de E** (padrão):
  - `audio_call`: `offerSdp` contém transceiver de áudio `a=recvonly` (H não liga o microfone local).
  - `video_call`: `offerSdp` contém transceivers de áudio e vídeo `a=recvonly` (H não liga câmera nem microfone local).
- **Duas vias (`sendrecv`)**:
  - `audio_call`: `offerSdp` com áudio `sendrecv`.
  - `video_call`: `offerSdp` com áudio e vídeo `sendrecv`.

### Fluxo esperado no E
1. Escutar `rooms/{roomCode}/signals/call`.
2. Quando `status == "ringing"`, `toUid == currentUser.uid` e `offerSdp != null`:
   - Exibir confirmação visível com **Permitir / Recusar**.
   - Se recusar → atualizar `status = "rejected"`, `answerSdp = null`.
   - Se permitir:
     - Verificar/solicitar permissão runtime (`RECORD_AUDIO` e, se `video_call`, `CAMERA`).
     - Iniciar `ForegroundService` (`microphone` e/ou `camera`).
     - Criar `PeerConnection` com STUN (e TURN opcional se configurado).
     - Chamar `setRemoteDescription(offerSdp)`.
     - Escutar `candidates` ordenados por `createdAt asc` (`limit(100)`), ignorando `fromUid == currentUser.uid`, usando **fila ICE** até `setRemoteDescription` concluir.
     - Adicionar trilha de áudio local (e vídeo local se `video_call`). Respeitar `sendrecv` se H também enviar mídia.
     - Criar `answer = createAnswer()`, chamar `setLocalDescription(answer)`.
     - Gravar no documento `signals/call`: `status = "accepted"`, mantendo `fromUid = H_UID`, `toUid = E_UID`, `offerSdp` intacto e `answerSdp = answer.sdp`.
     - Enviar cada `onIceCandidate` em `signals/call/candidates` (ignorar candidatos vazios ou `> 2048` chars).
3. Quando `status` virar `"ended"` ou `"rejected"` (ou H não responder): encerrar `PeerConnection`, liberar câmera/microfone e parar o `ForegroundService`.
4. **Timeout em H:** se E não responder em **45 segundos**, H encerra automaticamente com `status = "ended"` e exibe aviso honesto.

---

## 5. Canal de controle P2P (`RTCDataChannel` label: `"controls"`)

Criado por **H** dentro da mesma `PeerConnection` de `signals/call`.

### Comandos enviados por H → E (JSON UTF-8)
- Lanterna (somente com sessão de vídeo ativa):
  ```json
  { "type": "torch", "enabled": true }
  ```
- Alternar câmera frontal/traseira:
  ```json
  { "type": "switch_camera" }
  ```

### Confirmações suportadas por H vindas de E → H (JSON UTF-8)
H já trata os seguintes ACKs automaticamente:
- `{ "type": "torch_state", "enabled": true | false }`
- `{ "type": "camera_facing", "facing": "front" | "back" }`
- `{ "type": "control_error", "code": "no_flash" }` (máx. 64 chars)

---

## 6. Transmissão de tela (`rooms/{roomCode}/signals/screen`)

**Atenção à convenção de papéis (invertida após o aceite de E):**
1. **H solicita a tela:**
   - `fromUid`: `H_UID`, `toUid`: `E_UID`, `type`: `"screen_share"`, `status`: `"ringing"`, `offerSdp`: `null`, `answerSdp`: `null`.
2. **E recebe e decide:**
   - Se recusar → `status = "rejected"`.
   - Se aceitar → exibe diálogo oficial `MediaProjectionManager.createScreenCaptureIntent()`.
   - Após `RESULT_OK`, inicia `ForegroundService` (`mediaProjection`), captura a tela via `VirtualDisplay`, cria `PeerConnection` e gera **`offerSdp`**.
   - **E grava em `signals/screen` invertendo `fromUid`/`toUid`:**
     - `fromUid`: **`E_UID`** (quem criou a oferta)
     - `toUid`: **`H_UID`** (quem deve responder)
     - `status`: `"accepted"`
     - `offerSdp`: `<SDP gerado por E>`
     - `answerSdp`: `null`
3. **H detecta** (`status == 'accepted' && toUid == H_UID && offerSdp != null && answerSdp == null`):
   - Cria `answerSdp` e grava mantendo `fromUid: E_UID`, `toUid: H_UID`, `offerSdp` e preenchendo `answerSdp`.
4. **E aplica `answerSdp`** (pois `fromUid == E_UID`), esvazia fila de ICE candidates e inicia o stream.
5. **Encerramento:** qualquer lado grava `status = "ended"` e encerra o `ForegroundService` e os tracks imediatamente. H também detecta `track.onended` se o usuário parar pela barra de notificação do Android.

---

## 7. Telemetria e notificações (opcionais — somente E grava)

As regras já permitem que exclusivamente o `guestUid` (E) grave nestes caminhos:

### `rooms/{roomCode}/state/telemetry` (`firestore.rules` L78–110, L199–210)
```json
{
  "ownerUid": "<E_UID>",
  "batteryPercent": 85,
  "batteryCharging": false,
  "batteryUpdatedAt": "<serverTimestamp | null>",
  "wifiName": "MinhaRede",
  "lat": -23.55,
  "lng": -46.63,
  "accuracyMeters": 15,
  "locationSharing": false,
  "locationUpdatedAt": "<serverTimestamp | null>",
  "cameraSharing": false,
  "micSharing": false,
  "screenSharing": false,
  "updatedAt": "<serverTimestamp>"
}
```
- H já usa `telemetry.updatedAt` para exibir presença honesta (`Sinal de E agora` quando `<= 2 min`, `Último sinal há X min` quando mais antigo, `Vínculo salvo · sem telemetria de E` quando ausente).

### `rooms/{roomCode}/notifications/{id}` (`firestore.rules` L136–144, L239–247)
```json
{
  "ownerUid": "<E_UID>",
  "appName": "WhatsApp",
  "title": "Título opcional (<= 120 chars)",
  "body": "Corpo opcional (<= 500 chars)",
  "receivedAt": "<serverTimestamp>"
}
```
- Exige `NotificationListenerService` autorizado manualmente pelo usuário nos ajustes do Android.

---

## 8. TURN opcional para redes 4G/5G restritivas (CGNAT)

H já lê automaticamente variáveis de ambiente (sem hardcode de credenciais):
- `VITE_TURN_URL` (uma ou mais URLs separadas por vírgula, ex.: `turns:turn.exemplo.com:443`)
- `VITE_TURN_USERNAME`
- `VITE_TURN_CREDENTIAL`

Sem TURN configurado, H usa STUN público do Google (`stun.l.google.com:19302`, `stun1.l.google.com:19302`) e informa honestamente quando uma falha P2P pode ser causada por CGNAT/firewall.

---

## 9. Resumo de permissões Android no H (`br.familia.he`)

Injetadas automaticamente e de forma idempotente pelo script `.github/scripts/configure-android-permissions.py` após `npx cap sync android`:
- `android.permission.INTERNET`
- `android.permission.ACCESS_NETWORK_STATE`
- `android.permission.CAMERA` (usada somente no modo duas vias)
- `android.permission.RECORD_AUDIO` (usada somente no modo duas vias)
- `android.permission.MODIFY_AUDIO_SETTINGS`
- `android.permission.POST_NOTIFICATIONS`
- `<uses-feature android:required="false">` para câmera, autofocus e microfone

O `BridgeWebChromeClient` do Capacitor 9 já trata `onPermissionRequest` para `VIDEO_CAPTURE` e `AUDIO_CAPTURE` em origens confiáveis.

---

## 8. Dependência futura para atualização GPS sob demanda (H → E)

No estado atual do app E (`TelemetryReporter.kt`), a localização é publicada automaticamente por heartbeat (`45s`) e por `LocationManager` (`60s` / `20m`), e o `firestore.rules` atual usa `hasOnly(...)` estrito em `state/telemetry` e `signals/*`.

- **O que H já faz hoje (compatível sem alterar E/Firestore):** o botão circular de atualizar no canto inferior esquerdo do mapa executa `getDocFromServer()` em `rooms/{roomCode}/state/telemetry` (ignorando cache local) e compara `locationUpdatedAt`, `lat`, `lng` e `accuracyMeters` antes de declarar atualização.
- **O que precisará ser atualizado futuramente em E (e autorizado no `firestore.rules`):** criar um sinal/comando explícito (ex.: `location_refresh` com timestamp/requestId) que H grave e E escute para disparar uma leitura imediata via `LocationManager.getCurrentLocation()` (API 30+) / atualização pontual em `TelemetryReporter.kt`, publicando o novo ponto com `locationUpdatedAt = serverTimestamp()`.


---

## 10. Dependência futura para estado de bloqueio e tela do dispositivo E

O app H já exibe o ícone de status (ao lado esquerdo do Wi-Fi) e bloqueia funcionalmente solicitações de tela, câmera e áudio enquanto não houver confirmação recente de que o dispositivo E está com a tela ligada e desbloqueado.

### O que H já aceita hoje (retrocompatível)
1. **Telemetria Firestore (`rooms/{roomCode}/state/telemetry`):**
   - `deviceLocked: boolean` (`KeyguardManager.isKeyguardLocked`)
   - `screenOn: boolean` (`PowerManager.isInteractive`)
   - `lockStateUpdatedAt: Timestamp` (`FieldValue.serverTimestamp()`)
2. **Canal de controle WebRTC (`RTCDataChannel` label `"controls"`):**
   ```json
   {
     "type": "device_lock_state",
     "locked": true,
     "screenOn": false,
     "updatedAtMs": 1700000000000
   }
   ```

### O que precisará ser atualizado futuramente no app E (`br.familia.e`) e no `firestore.rules`
- **Sem permissão nova no Manifest:** usar `KeyguardManager.isKeyguardLocked` + `PowerManager.isInteractive`.
- **`HeConnectionService.kt`:** registrar um `BroadcastReceiver` dinâmico para `Intent.ACTION_SCREEN_ON`, `Intent.ACTION_SCREEN_OFF` e `Intent.ACTION_USER_PRESENT` (além de publicar a leitura inicial ao iniciar o serviço e no heartbeat).
- **`TelemetryReporter.kt` / `RoomRepository.kt`:** incluir `deviceLocked`, `screenOn` e `lockStateUpdatedAt` nos updates de `state/telemetry`.
- **`HeWebRtcManager.kt`:** opcionalmente enviar `{ type: "device_lock_state", locked, screenOn, updatedAtMs }` no `RTCDataChannel` `"controls"` sempre que houver mudança imediata de estado durante uma chamada.
- **`firestore.rules`:** adicionar `deviceLocked`, `screenOn` e `lockStateUpdatedAt` à lista permitida em `isValidTelemetry(...)` com validação de tipos (`bool`, `bool`, `timestamp`).
