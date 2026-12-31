import { fileURLToPath } from 'node:url';

// The built program of an app.
export const built = (app: string): string =>
  fileURLToPath(new URL(`../apps/${app}/dist/${app}.mjs`, import.meta.url));
