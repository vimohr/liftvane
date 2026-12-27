import { Capacitor } from '@capacitor/core';
import { setupIonicReact } from '@ionic/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import '@ionic/react/css/padding.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/palettes/dark.system.css';
import './app/theme.css';

import { App } from './app/App';
import { registerServiceWorker } from './services/serviceWorker';
import { listenForInstallPrompt } from './state/webApp';

setupIonicReact();

if (!Capacitor.isNativePlatform()) {
  listenForInstallPrompt();
  if (import.meta.env.PROD) registerServiceWorker();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
