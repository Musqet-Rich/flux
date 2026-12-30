import type { Seam } from '../connection/seam.ts';
import { watched } from '../connection/watched.ts';
import type { Home } from './home.ts';
import { lineNumbers } from './line-numbers.ts';
import { RelayLine } from './relay-line.ts';
import type { Trouble } from './trouble.ts';

// The real way to a box: through the relay, encrypted from this browser to the box. How long to
// wait between two tries is up to whoever opens lines.
export const relaySeam = (home: Home): Seam => {
  const trouble = watched<Trouble>({ state: 'none' });
  const caution = { asksFirst: false, untilUp: lineNumbers.mostUntilUp };
  return {
    open: (events, avoid = []) =>
      new RelayLine({ home, events, avoid, trouble: trouble.set, caution }),
    members: home.members,
    questions: {
      now: home.questions.now,
      watch: home.questions.watch,
      answer: (answer) => {
        home.answer(answer);
      },
    },
    trouble,
    membership: {
      self: home.id,
      removed: home.removals,
      remove: (removal) => {
        home.remove(removal);
      },
    },
  };
};
