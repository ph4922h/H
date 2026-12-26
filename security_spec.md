# Especificação de Segurança — Sistema Privado H & E

## Invariantes de Dados
1. Apenas usuários autenticados via Google com `email_verified == true` podem escrever ou ler dados privados.
2. Cada sala `/rooms/{roomId}` vincula exatamente dois dispositivos: `hostUid` (H) e `guestUid` (E). Nenhum terceiro consegue listar salas (`allow list: if false`) nem ler uma sala já pareada.
3. Somente o dispositivo **E** (`guestUid`) pode criar ou atualizar a telemetria em `/rooms/{roomId}/state/telemetry` — o dispositivo **H** não pode forjar bateria, localização ou indicadores de compartilhamento de **E**.
4. Somente membros da sala (`hostUid` ou `guestUid`) podem ler ou escrever sinalizações WebRTC e candidatos ICE.
5. Campos imutáveis (`uid`, `roomCode`, `hostUid`, `createdAt`) não podem ser alterados após criação.
6. Todos os timestamps (`createdAt`, `updatedAt`) devem ser iguais a `request.time`.

## Payloads Maliciosos Testados (Dirty Dozen)
1. **Shadow field em `/users/{uid}`**: inclusão de `isAdmin: true`. Bloqueado por `hasOnly`.
2. **Spoof de `uid` em `/users/{uid}`**: `uid` diferente de `request.auth.uid`. Bloqueado por verificação de identidade.
3. **Listagem de salas `/rooms`**: tentativa de `list` em todas as salas. Bloqueado por `allow list: if false`.
4. **Terceiro lendo sala pareada**: UID C tenta `get` em sala com `status == 'paired'`. Bloqueado.
5. **Host se passando por Guest**: `hostUid` tenta entrar na própria sala como `guestUid`. Bloqueado por `request.auth.uid != existing().hostUid`.
6. **Sequestro de sala pareada**: UID C tenta sobrescrever `guestUid` quando `status == 'paired'`. Bloqueado.
7. **Forja de bateria por H**: `hostUid` tenta escrever em `/rooms/{roomId}/state/telemetry`. Bloqueado (`room.guestUid == request.auth.uid`).
8. **Coordenada inválida**: `lat: 200` ou `batteryPercent: 150`. Bloqueado por limites numéricos.
9. **Timestamp falso**: `updatedAt` vindo do cliente em vez de `serverTimestamp()`. Bloqueado por `== request.time`.
10. **ID de documento envenenado**: string com mais de 128 chars ou caracteres inválidos. Bloqueado por `isValidId()`.
11. **SDP gigante (DoW)**: `offerSdp` acima de 16.000 bytes. Bloqueado por `.size() <= 16000`.
12. **E-mail não verificado**: token com `email_verified: false`. Bloqueado por `isVerified()`.
