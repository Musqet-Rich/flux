import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import type { Reached } from './app-line.ts';
import { checkApp } from './check-app.ts';
import type { Running } from './fluxd-program.ts';
import { fluxdAt } from './fluxd-program.ts';
import type { LooseWire } from './loose-wire.ts';
import { looseWire } from './loose-wire.ts';
import type { Person } from './people.ts';
import type { RealRelay } from './real-relay.ts';
import { callBox } from './real-relay.ts';
import { tempFolder } from './temp-folder.ts';
import { joined } from './whole-box.ts';

export interface BenchBox extends Reached {
  // The file of its fluxd. With another one it is updated, or goes back, at its next start.
  program: string;
  // Changes its members while it does not run.
  before: (change: (box: Box) => Promise<unknown>) => Promise<void>;
  // Starts fluxd, as a program of its own. Resolves once it is in its room.
  start: () => Promise<void>;
  // Ends it at once.
  kill: () => Promise<void>;
  // Tells it to end.
  stop: () => Promise<void>;
  // Falls asleep: it stands still, and its connections are dead afterwards. Wakes when that is called.
  sleep: () => () => void;
  wire: LooseWire;
  // What its terminal shows of its members.
  members: () => Promise<string>;
  // Removes one there.
  remove: (id: string) => Promise<void>;
  // The app, connected to it.
  app: () => Promise<CheckApp>;
  // All that was said of trouble since it was started.
  errors: () => string;
}

// Answers what it asks before it removes one, and no other with it.
const removeAt = async ({ child, until, ended }: Running): Promise<void> => {
  await until('Press Enter if it is not');
  child.stdin.write('\n');
  await until('Press Enter if it is right');
  child.stdin.write('\n');
  await until('(yes/no)');
  child.stdin.write('yes\n');
  await until('Removed: ');
  child.stdin.end();
  await ended;
};

// One box of the bench, which does not run yet.
export const benchBox = async (
  relay: RealRelay,
  app: Person,
  program: string,
): Promise<BenchBox> => {
  const [home, folder, wire] = [
    await tempFolder(),
    await tempFolder(),
    await looseWire(relay.port),
  ];
  const { id, pair, close } = await openBox(folder);
  close();
  const box = { id, pair };
  let running: Running | undefined;
  const end = async (signal: NodeJS.Signals): Promise<void> => {
    running?.child.kill(signal);
    await running?.ended;
  };
  const bench: BenchBox = {
    ...box,
    program,
    wire,
    before: async (change) => {
      const open = await openBox(folder);
      await change(open);
      open.close();
    },
    start: async () => {
      const caller = await callBox(relay, app, box);
      running = fluxdAt(bench.program).atRelay(home, folder, wire.url.origin);
      await joined(caller);
      caller.close();
    },
    kill: () => end('SIGKILL'),
    stop: () => end('SIGTERM'),
    sleep: () => {
      running?.child.kill('SIGSTOP');
      wire.freeze();
      return () => {
        running?.child.kill('SIGCONT');
      };
    },
    members: async () => (await fluxdAt(bench.program).run(home, folder, 'members').ended).out,
    remove: async (who) =>
      removeAt(fluxdAt(bench.program).typed(home, folder, `fluxd members remove ${who}`)),
    app: () => checkApp({ relay, app, box }),
    errors: () => running?.errors() ?? '',
  };
  return bench;
};
