import { unitFile } from '../service/unit-file.ts';
import { StartError } from '../start-error.ts';
import { unitThere } from './unit-there.ts';
import { visible } from './visible.ts';

// Where systemd does not run, as in a container or for root, nobody can end a service whose file is there. Without
// its program systemd would try to start it every 3 seconds once it runs again, so the file is in the way. The
// container can also share the home folder with its computer, where the service runs.
export const refuseUnit = (home: string, starter: string): void => {
  if (unitThere(home, starter) !== 'maybe-own') return;
  throw new StartError(
    `fluxd is a service by ${visible(unitFile.pathIn(home))}, and there is no systemd here that could end it. Nothing was changed. If this home folder belongs to a computer with systemd, type the same there, not in a container. Only if there is no such computer, delete that file, and then type the same again.`,
  );
};
