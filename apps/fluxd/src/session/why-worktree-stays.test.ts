import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { removalWorld } from '../../test/removal-world.ts';
import { sessionLog } from './session-log.ts';
import { whyWorktreeStays } from './why-worktree-stays.ts';

test('what the log says of the session keeps it', async () => {
  const { parts, log, change, send } = await removalWorld();
  const why = (isErased = false) => whyWorktreeStays.why(parts, log, { isErased });
  expect(why()).toBeUndefined();
  change({ doing: 'compact' });
  expect(why()).toBe('The agent is at work.');
  change({ doing: 'none', run: 'working' });
  expect(why()).toBe('The agent is at work.');
  const about = 'The session is about to go to another folder.';
  change({ run: 'finished', afterTurn: { move: { box: APP } } });
  expect(why()).toBe(about);
  const repo = { remote: 'example.invalid/team/web' };
  change({ afterTurn: { move: null, worktree: { repo } } });
  expect(why()).toBe(about);
  change({ afterTurn: null });
  send();
  expect(why()).toBe('A message waits for the agent.');
  expect(why(true)).toBeUndefined();
});

test('a session in the same folder that another box runs by now is not in the way', async () => {
  const { parts, log, store, folder } = await removalWorld();
  const other = `${BOX}-two`;
  store.append([sessionLog(parts, other).change({ run: 'finished', doing: 'none', folder })]);
  expect(whyWorktreeStays.why(parts, log)).toBe(
    'Another session works in it, or did and can still be brought back.',
  );
  const body = { box: APP, how: 'taken', position: { log: store.log, seq: 1000 } };
  store.append([{ kind: 'session.owner', session: other, term: 2, body }]);
  expect(whyWorktreeStays.why(parts, log)).toBeUndefined();
});

test('of its pull requests only the merged ones count', async () => {
  const { log, change } = await removalWorld();
  const one = { waits: false, head: 'a' } as const;
  change({
    pullRequests: [
      { ...one, id: 'github.com/team/web#1', state: 'closed' },
      { ...one, id: 'github.com/team/web#2', state: 'merged', head: 'b' },
      { id: 'github.com/team/web#3', state: 'merged', waits: false },
    ],
  });
  expect(whyWorktreeStays.merged(log)).toEqual(['b']);
});
