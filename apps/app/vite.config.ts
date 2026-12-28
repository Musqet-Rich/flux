import { defineConfig } from 'vite';

// Those that show the app on the pretend fluxd (ADR 0067). Named one by one, so that a mode nobody
// thought of is a release.
const pretending = new Set(['development', 'demo']);

export default defineConfig(({ mode }) => ({
  define: { FLUX_PRETENDS: JSON.stringify(pretending.has(mode)) },
  // In a folder of its own, or a demo could be packed as a release.
  build: { outDir: pretending.has(mode) ? 'dist-demo' : 'dist' },
  // Not Vite's default 5173, which V2's dev server uses; strict, so a taken port is an error and
  // not a silent move to the next one.
  server: { port: 5183, strictPort: true },
}));
