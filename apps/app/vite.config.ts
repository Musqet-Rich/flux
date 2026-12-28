import { defineConfig } from 'vite';

// Not Vite's default 5173, which V2's dev server uses; strict, so a taken port is an error and
// not a silent move to the next one.
export default defineConfig({
  server: { port: 5183, strictPort: true },
});
