import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

async function syncServiceWorkerForRuntime(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (Capacitor.isNativePlatform()) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((reg) => reg.unregister()));
    } catch {
      // Ignorar falha de limpeza de SW no WebView
    }
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.allSettled(keys.map((key) => window.caches.delete(key)));
      }
    } catch {
      // Ignorar falha de limpeza de CacheStorage no WebView
    }
    return;
  }

  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

void syncServiceWorkerForRuntime();

createRoot(document.getElementById('root')!).render(<App />);
