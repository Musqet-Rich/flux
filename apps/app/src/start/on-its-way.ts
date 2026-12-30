import type { Watched } from '../connection/watched.ts';
import type { OnItsWay } from '../files/ask-before-leaving.ts';
import type { AppParts } from '../page/app-parts.ts';

type Sent = Watched<ReadonlyMap<string, { is: string }>>;

const unsaved = ({ now, watch }: Sent): OnItsWay => ({
  watch,
  get isBusy() {
    return [...now().values()].some(({ is }) => is === 'sent');
  },
});

// What only this page has until a box has it: files, messages and all else that is asked of a session,
// settings, and what is said of the accounts. Also what this device is being given, as a download ends
// with the page.
export const onItsWay = ({
  uploads,
  downloads,
  connection: { commands },
  changes,
  answers,
}: Pick<AppParts, 'uploads' | 'downloads' | 'connection' | 'changes' | 'answers'>): OnItsWay[] => [
  uploads,
  downloads,
  {
    watch: commands.watch,
    get isBusy() {
      return commands.now().some(({ state }) => state.state === 'sending');
    },
  },
  unsaved(changes.standing),
  unsaved(answers.standing),
];
