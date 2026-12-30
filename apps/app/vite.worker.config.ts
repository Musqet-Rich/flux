import { defineConfig } from 'vite';

// The service worker, built after the app and into the same folder. It is one file that needs no
// other: a browser goes on using the one it has, also once a new release has taken the rest away.
// Its name never changes, or a browser would not find the next one.
export default defineConfig({
  publicDir: false,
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
