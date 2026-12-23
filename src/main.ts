import { enableProdMode } from '@angular/core';
import { platformBrowser } from '@angular/platform-browser';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';

// Normalize old bookmarks before Angular reads the initial URL or a history entry.
function migrateHashRoute(): void {
  if (location.pathname !== '/' || !location.hash.startsWith('#/') || location.hash.startsWith('#//')) return;
  const target = new URL(location.hash.slice(1), location.origin);
  if (target.origin !== location.origin) return;
  if (!target.search) target.search = location.search;
  history.replaceState(history.state, '', target.href);
}

migrateHashRoute();
window.addEventListener('popstate', migrateHashRoute);

if (environment.production) {
  enableProdMode();
}

platformBrowser().bootstrapModule(AppModule)
  .catch(err => console.error(err));
