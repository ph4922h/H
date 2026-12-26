/**
 * Configuração pronta para empacotar este mesmo projeto React/TypeScript
 * como APK Android privado (H e E) usando Capacitor + Android Studio gratuito.
 *
 * Para usar localmente no seu computador:
 *   npm install @capacitor/core @capacitor/cli @capacitor/android
 *   npx cap add android
 *   npm run build && npx cap sync android
 *   npx cap open android
 */
const config = {
  appId: 'br.familia.he',
  appName: 'H & E',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0A0C10',
    allowMixedContent: false,
  },
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com'],
      serverClientId: '918170208405-icqq925gkh8jin6ndotmo8n7ppcgu8ve.apps.googleusercontent.com',
    },
  },
};

export default config;
