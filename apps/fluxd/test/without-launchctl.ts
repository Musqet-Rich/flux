import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

import { noLaunchctl } from './no-launchctl.ts';
import { onlyTemp } from './only-temp.ts';

const changed = (text: string, file: string): string =>
  onlyTemp.intoSource(noLaunchctl.isIn(file) ? noLaunchctl.takenOutOf(text) : text, file);

// Loaded ahead of a fluxd that a test starts from its sources: `node --import <this file> src/index.ts`.
registerHooks({
  load: (url, context, next) => {
    const loaded = next(url, context);
    if (!url.startsWith('file:')) return loaded;
    const file = fileURLToPath(url);
    if (!noLaunchctl.isIn(file) && !onlyTemp.hasOne(file)) return loaded;
    const { source } = loaded;
    const text =
      typeof source === 'string' ? source : new TextDecoder().decode(source ?? undefined);
    return { ...loaded, source: changed(text, file) };
  },
});
