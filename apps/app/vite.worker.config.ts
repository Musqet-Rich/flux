import { defineConfig } from 'vite';

import { checkNames } from '../../scripts/check-names.ts';
import { iconPath } from '../../scripts/icon-path.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';
import { writeLicences } from '../../scripts/write-licences.ts';

// The service worker, built after the app and into the same folder. It is one file that needs no
// other: a browser goes on using the one it has, also once a new release has taken the rest away.
// Its name never changes, or a browser would not find the next one.
export default defineConfig({
  publicDir: false,
  define: stampBuild(process.env),
  // No package is in it today. If one is, its licence does not take the place of those of the app.
  plugins: [iconPath(), writeLicences('licences-worker.txt'), checkNames()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/worker/service-worker.ts',
      formats: ['iife'],
      name: 'fluxWorker',
      fileName: () => 'service-worker.js',
    },
  },
});
