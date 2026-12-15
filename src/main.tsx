import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AppDialogs, confirmDialog, notify } from './components/Common/AppDialogs';
import { registerSW } from 'virtual:pwa-register';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
      if (registration.active?.scriptURL.endsWith('/sw.js')) {
        registration.unregister();
      }
    });
  });
}

// Los avisos del sistema ya no detienen la pantalla con la ventana del navegador.
window.alert = notify;

const updateSW = registerSW({
  async onNeedRefresh() {
    if (await confirmDialog({ title: 'Nueva versión disponible', message: '¿Actualizar ahora?', confirmLabel: 'Actualizar', cancelLabel: 'Después' })) {
      updateSW(true);
    }
  },
  onOfflineReady() {
    console.log('📴 App lista para uso offline');
  },
  onRegistered(r) {
    console.log('✅ Service Worker registrado');
    if (r) {
      r.update();
      setInterval(() => {
        r.update();
      }, 60 * 60 * 1000);
    }
  },
  onRegisterError(error) {
    console.error('❌ Error registrando Service Worker:', error);
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <AppDialogs />
  </StrictMode>
);
