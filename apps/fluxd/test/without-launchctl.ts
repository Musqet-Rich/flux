import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

import { noLaunchctl } from './no-launchctl.ts';

// Loaded ahead of a fluxd that a test starts from its sources: `node --import <this file> src/index.ts`.
registerHooks({
  load: (url, context, next) => {
    const loaded = next(url, context);
    if (!url.startsWith('file:') || !noLaunchctl.isIn(fileURLToPath(url))) return loaded;
    const { source } = loaded;
    const text =
      typeof source === 'string' ? source : new TextDecoder().decode(source ?? undefined);
    return { ...loaded, source: noLaunchctl.takenOutOf(text) };
  },
});
