# Empacotamento Android Privado (App H) — Capacitor

Este projeto atua como **aplicativo H (Responsável)**, utilizando a base React/TypeScript e sendo pronto para gerar o **APK Android privado gratuito** (pacote `br.familia.he`) com Capacitor + Android Studio, conectado ao mesmo projeto Firebase `burnished-thinker-n4flp` e banco `ai-studio-hhe-2dc1da6b-5ef4-4862-aba7-8382c109d399` do aplicativo E.

## 1. Configuração do App no Firebase Console (Projeto `burnished-thinker-n4flp`)

Para o Login com Google nativo funcionar no APK do app H:
1. No Firebase Console, adicione um app **Android** com o Application ID exato: **`br.familia.he`** (distinto de `br.familia.e`).
2. Cadastre a impressão digital **SHA-1** e **SHA-256** da keystore que assinará o APK do H.
3. Baixe o arquivo `google-services.json` específico para `br.familia.he` e configure-o no Secret `GOOGLE_SERVICES_JSON` do GitHub (ou coloque localmente em `android/app/google-services.json`).
4. Verifique se o `google-services.json` possui o `package_name: "br.familia.he"` e o Web Client ID (`client_type: 3`) correspondente a `918170208405-icqq925gkh8jin6ndotmo8n7ppcgu8ve.apps.googleusercontent.com`.

## 2. Gerar o projeto Android no computador

```bash
npm install
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npm run build
npx cap sync android
npx cap open android
```

No Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## 3. Permissões Android necessárias no `AndroidManifest.xml`

- `INTERNET` e `ACCESS_NETWORK_STATE` (Firebase e WebRTC)
- `ACCESS_COARSE_LOCATION` e `ACCESS_FINE_LOCATION` (localização autorizada)
- `CAMERA` e `RECORD_AUDIO` (chamadas de vídeo e áudio mediante aceitação)
- `POST_NOTIFICATIONS` (avisos visíveis de chamada e compartilhamento)

## 4. Login Google nativo no APK Android (já integrado no código)

O código já utiliza `@capacitor-firebase/authentication` com `skipNativeAuth: true` no APK (mantendo `signInWithPopup` na web). O bloco `rgcfaIncludeGoogle = true` em `android/variables.gradle` e a restauração do Secret `GOOGLE_SERVICES_JSON` já estão configurados no `.github/workflows/build-apk.yml`.

## 5. TURN gratuito opcional para 4G/5G restritivo

O sistema utiliza servidores STUN públicos gratuitos do Google em `src/services/webrtcService.ts`. Caso necessário em redes restritivas (CGNAT), adicione um servidor TURN em `DEFAULT_RTC_CONFIGURATION.iceServers`.

