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
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
