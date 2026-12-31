import type { Places } from './places-in.ts';
import { commandHere } from './command-here.ts';
import { onEnding } from './on-ending.ts';
import { serviceHere } from './service-here.ts';
import type { ToInstallFluxd } from './to-install.ts';
import type { Installed } from './what-is-installed.ts';

// Says what is installed already, and what to type. Gives the exit code.
export const sayThere = (at: ToInstallFluxd, places: Places, there: Installed): number => {
  const { print, env, platform } = at;
  const service = serviceHere(at, places);
  print(there.says);
  if (there.toMove !== undefined) {
    print('To install it anew, type this, and then the line of a release that is not older:');
    // Else it would go on with the program that was moved, and hold the box.
    if (service?.isOurs === true) print(`  ${service.toEnd}`);
    print(`  ${there.toMove}`);
    if (service?.isOurs === true) print(onEnding);
  }
  if (!there.isFine) return 1;
  if (service?.isOurs === false) {
    const { name } = commandHere(places, env['PATH'] ?? '');
    print(`It does not run as a service. To have that: ${name} service install`);
    print(`Then, to let in your browser: ${name} pair`);
    return 1;
  }
  print(platform === 'darwin' ? 'How it does: fluxd service status' : 'To start it: fluxd');
  return 0;
};
