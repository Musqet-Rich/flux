import { defineConfig, type Plugin } from 'vite';

import { checkNames } from '../../scripts/check-names.ts';
import { buildOf } from '../../scripts/build-of.ts';
import { iconPath } from '../../scripts/icon-path.ts';
import { loadAgain } from '../../scripts/load-again.ts';
import { stampBuild } from '../../scripts/stamp-build.ts';
import { writeLicences } from '../../scripts/write-licences.ts';
import { appName } from './src/page/app-name.ts';

// Those that show the app on the pretend fluxd (ADR 0067). Named one by one, so that a mode nobody
// thought of is a release.
const pretending = new Set(['development', 'demo']);

// Nothing is painted before the script has set the theme, or a page kept dark begins light. Vite
// writes the tag anew, so it cannot be said in index.html. A browser that does not know it ignores it.
const paintOnceStarted: Plugin = {
  name: 'paint-once-started',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html.replace('<script type="module"', '<script type="module" blocking="render"'),
  },
};

// The title of the page, also the name that a phone offers for the home screen.
const named = (name: string): Plugin => ({
  name: 'name-the-page',
  transformIndexHtml: (html) => html.replace('<title>Flux</title>', `<title>${name}</title>`),
});

const name = appName(buildOf(process.env).version);

export default defineConfig(({ mode }) => ({
  plugins: [
    iconPath(),
    loadAgain(),
    paintOnceStarted,
    named(name),
    writeLicences('licences.txt', import.meta.dirname),
    checkNames(),
  ],
  // The name and the icons for a home screen. Both folders have the same files.
  publicDir: name === 'Flux' ? 'public' : 'public-rc',
  define: { ...stampBuild(process.env), FLUX_PRETENDS: JSON.stringify(pretending.has(mode)) },
  // In a folder of its own, or a demo could be packed as a release.
  build: { outDir: pretending.has(mode) ? 'dist-demo' : 'dist' },
  // Not Vite's default 5173, which V2's dev server uses; strict, so a taken port is an error and
  // not a silent move to the next one.
  server: { port: 5183, strictPort: true },
}));
