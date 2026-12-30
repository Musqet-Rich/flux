import type { SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import type { InboxPlaces } from './inbox-places.ts';
import { inboxPlaces } from './inbox-places.ts';

// Closing a team on a box played by hand, which refuses and answers when the test says.

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

type Request = ReturnType<HandSeam['line']['last']>;
interface World {
  seam: HandSeam;
  places: InboxPlaces;
  // What was asked of the box about these since the last time, by the title.
  asked: () => string[];
  answers: (name: string, says: (request: Request) => void) => Promise<void>;
}

const lead = madeRow('lead', { reportsTo: 'director' });
const under = (name: string, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { reportsTo: idOf('lead'), ...more });
const aboutOf = ({ params }: Request): string => {
  const { session } = params as { session: string };
  return session.slice(idOf('').length);
};
const start = (...builders: SessionRow[]): World => {
  const seam = new HandSeam();
  seam.leaves = 'sessions.list';
  const places = inboxPlaces(new Connection(seam, { version: '3.0.0' }), { ahead: () => 0 });
  seam.line.hello();
  seam.line.answer(seam.line.last('sessions.list'), { sessions: [lead, ...builders] });
  let heard = 0;
  return {
    seam,
    places,
    asked: () => {
      const all = seam.line.asked('value.set');
      const fresh = all.slice(heard).map((one) => aboutOf(one));
      heard = all.length;
      return fresh;
    },
    answers: async (name, says) => {
      const request = seam.line.asked('value.set').findLast((one) => aboutOf(one) === name);
      if (request === undefined) throw new Error(`nothing was asked of ${name}`);
      says(request);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
};
const settledRow = (name: string, more: Partial<SessionRow> = {}): SessionRow =>
  under(name, { place: { place: 'settled', turn: 'turn-1', at: noon }, ...more });
// The box does it, and says how the row is now.
const does =
  ({ seam }: World, row?: SessionRow) =>
  (request: Request): void => {
    if (row !== undefined) seam.line.live('session', row);
    seam.line.answer(request, { stamp: 8 });
  };
const refuses =
  ({ seam }: World, code: string, text?: string) =>
  (request: Request): void => {
    seam.line.refuse(request, code, text);
  };
const seen = new Set([idOf('a'), idOf('b')]);

test('nothing is asked about the Lead before each Builder is closed, so a page can end at any moment', async () => {
  const one = start(under('a'), under('b'));
  one.places.settle(lead);
  expect(one.asked()).toEqual([]);
  one.places.closeTeam(seen);
  expect(one.asked()).toEqual(['a', 'b']);
  await one.answers('a', does(one, settledRow('a')));
  expect(one.asked()).toEqual([]);
  await one.answers('b', does(one, settledRow('b')));
  expect(one.asked()).toEqual(['lead']);
});

test('if one is refused the others go on, the Lead stays, and the next press takes the rest', async () => {
  const one = start(under('a'), under('b'));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  one.asked();
  await one.answers('a', refuses(one, 'not_allowed', 'It cannot be now.'));
  await one.answers('b', does(one, settledRow('b')));
  expect(one.asked()).toEqual([]);
  expect(one.places.asked.now()?.said).toBe('Settled: “b”. Not settled: “a”: It cannot be now.');
  one.places.closeTeam(seen);
  expect(one.asked()).toEqual(['a']);
  await one.answers('a', does(one, settledRow('a')));
  expect(one.asked()).toEqual(['lead']);
  await one.answers('lead', does(one));
  expect(one.places.asked.now()).toBeNull();
  expect(one.places.notices.now().at(-1)?.text).toBe('Settled: “lead” and its 2 Builders.');
});

test('if the box refuses the Lead, that is said and the Builders are named as settled', async () => {
  const one = start(under('a'));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  await one.answers('a', does(one, settledRow('a')));
  await one.answers('lead', refuses(one, 'not_allowed', 'This Lead still has an open Builder.'));
  expect(one.places.asked.now()?.said).toBe(
    'Settled: “a”. Not settled: “lead”: This Lead still has an open Builder.',
  );
});

test('a Builder that opens again for a message is not called settled, and one undo is enough', async () => {
  const one = start(under('a', { queued: 1 }));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  await one.answers('a', does(one, settledRow('a')));
  const turn = { id: 'turn-2', openedBy: 'message' } as const;
  one.seam.line.live('session', settledRow('a', { state: madeState({ run: 'working', turn }) }));
  await one.answers('lead', refuses(one, 'not_allowed', 'This Lead still has an open Builder.'));
  expect(one.places.asked.now()?.said).toBe(
    'Settled, and open again: “a”. Not settled: “lead”: This Lead still has an open Builder.',
  );
  one.places.closeTeam(seen);
  const again = { place: 'settled', turn: 'turn-2', at: noon } as const;
  await one.answers('a', (request) => {
    one.seam.line.live('session', settledRow('a', { place: again, state: madeState({ turn }) }));
    one.seam.line.answer(request, { stamp: 9 });
  });
  await one.answers('lead', does(one));
  expect(one.places.notices.now().at(-1)?.text).toBe(
    'Settled: “lead” and its Builder. Those at work settle when they are done.',
  );
  one.asked();
  one.places.notices.now().at(-1)?.undo?.();
  await one.answers('lead', does(one));
  expect(one.asked()).toEqual(['lead', 'a']);
  expect(one.seam.line.last('value.set').params).toMatchObject({ stamp: 9 });
});

test('the Lead is settled as it is once its Builders are', async () => {
  const one = start(under('a'));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  const state = madeState({ turn: { id: 'turn-2', openedBy: 'message' } });
  one.seam.line.live('session', { ...lead, state });
  await one.answers('a', does(one, settledRow('a')));
  expect(one.seam.line.last('value.set').params).toMatchObject({
    body: { value: { place: 'settled', turn: 'turn-2' } },
  });
});

test('undo brings the Lead back first, and says who could not come back', async () => {
  const one = start(under('a'), under('b'));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  await one.answers('a', does(one, settledRow('a')));
  await one.answers('b', does(one, settledRow('b')));
  await one.answers('lead', does(one));
  one.asked();
  one.places.notices.now().at(-1)?.undo?.();
  expect(one.asked()).toEqual(['lead']);
  await one.answers('lead', does(one));
  expect(one.asked()).toEqual(['a', 'b']);
  await one.answers('a', refuses(one, 'newer'));
  await one.answers('b', does(one));
  expect(one.places.notices.now().at(-1)?.text).toBe(
    'Not all were brought back. “a”: It was changed somewhere else just now.',
  );
});

test('without its Lead no Builder is brought back', async () => {
  const one = start(under('a'));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  await one.answers('a', does(one, settledRow('a')));
  await one.answers('lead', does(one));
  one.places.notices.now().at(-1)?.undo?.();
  one.asked();
  await one.answers('lead', refuses(one, 'newer'));
  expect(one.asked()).toEqual([]);
  expect(one.places.notices.now().at(-1)?.text).toContain('Nothing was brought back.');
});

test('while the answer is on its way it can be put out of sight, and its end is told', async () => {
  const one = start(under('a', { state: madeState({ run: 'working' }) }));
  one.places.settle(lead);
  one.places.closeTeam(seen);
  one.places.leaveTeam();
  expect(one.places.asked.now()?.isHidden).toBe(true);
  // It comes back in sight, and is not begun anew.
  one.places.settle(lead);
  expect(one.places.asked.now()).toMatchObject({ isBusy: true, isHidden: false });
  one.places.leaveTeam();
  const place = { place: 'settled', turn: 'turn-1', at: noon } as const;
  await one.answers('a', does(one, under('a', { place, state: madeState({ run: 'working' }) })));
  await one.answers('lead', does(one));
  expect(one.places.notices.now().at(-1)?.text).toBe(
    'Settled: “lead” and its Builder. Those at work settle when they are done.',
  );
});
