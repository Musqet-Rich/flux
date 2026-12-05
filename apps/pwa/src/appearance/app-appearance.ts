import { browserStorage } from '../browser-storage.ts';
import type { SystemScheme } from './appearance.ts';
import { appearance } from './appearance.ts';

// The browser's appearance (ADR 0030): `localStorage` and the `prefers-color-scheme` media
// query. Built at import so main.ts can apply it before the app mounts; app-store.ts hands it
// to the store, which is how views reach it, and tests build their own with `appearance.create`.

const query = matchMedia('(prefers-color-scheme: dark)');
const system: SystemScheme = {
  dark: query.matches,
  onChange: (listener) => {
    query.addEventListener('change', (event) => {
      listener(event.matches);
    });
  },
};

export const appAppearance = appearance.create(browserStorage, system);
