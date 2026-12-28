import { fileURLToPath } from 'node:url';

// The built app beside the relay, both from the sources and from the relay's own build.
const appBesideUs = fileURLToPath(new URL('../../app/dist', import.meta.url));

// The folder of the built app. An empty variable counts as unset, as everywhere here.
export const appFolder = (env: NodeJS.ProcessEnv): string => {
  const set = env['FLUX3_APP_DIR'];
  return set === undefined || set.trim() === '' ? appBesideUs : set;
};
