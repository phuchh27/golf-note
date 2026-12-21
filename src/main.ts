import { bootstrapApplication } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfig } from './app/app.config';

if ('serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
    console.error('[App] Failed to register service worker', error);
  });
}

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));