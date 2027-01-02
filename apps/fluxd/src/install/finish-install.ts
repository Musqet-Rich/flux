import type { Places } from './places-in.ts';
import { runHere } from './run-here.ts';
import { commandHere } from './command-here.ts';
import { managerOf } from './manager-of.ts';
import type { ToInstallFluxd } from './to-install.ts';

// Has it run, if this system can, and says how to go on. Gives the exit code.
export const finishInstall = (at: ToInstallFluxd, places: Places, isKept: boolean): number => {
  const { version, env, print } = at;
  const { name, lines } = commandHere(places, env['PATH'] ?? '');
  const next = isKept
    ? 'Your devices are let in as before.'
    : `To let in your browser: ${name} pair`;
  const byHand = `To start it: ${name}`;
  if (managerOf(at) === undefined) {
    print(`\nfluxd ${version} is installed.`);
    print('It is no service, as there is no systemd here, so it runs while its window is open.');
    for (const line of [...lines, byHand]) print(line);
    print(isKept ? next : `Then, in a second window, to let in your browser: ${name} pair`);
    return 0;
  }
  const isService = runHere(places.starter, ['service', 'install'], env);
  print(
    isService
      ? `\nfluxd ${version} is installed and runs as a service.`
      : `\nfluxd ${version} is installed, but it does not run as a service. What is in the way is said above. To try again: ${name} service install`,
  );
  for (const line of lines) print(line);
  print(isService ? next : `Without a service: ${name}`);
  return isService ? 0 : 1;
};
