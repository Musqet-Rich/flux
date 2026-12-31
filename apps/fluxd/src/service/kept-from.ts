import type { OwnService } from './own-service.ts';

// What the service has and this terminal does not set. Without it a box would be left for a new and empty
// one, only because somebody typed the command in another window.
export const keptFrom = (
  env: NodeJS.ProcessEnv,
  { settings }: Pick<OwnService, 'settings'>,
): Record<string, string> =>
  Object.fromEntries(
    ['FLUXD_DATA', 'FLUXD_REPOS'].flatMap((name) => {
      const had = settings?.env[name];
      return had === undefined || (env[name] ?? '') !== '' ? [] : [[name, had]];
    }),
  );
