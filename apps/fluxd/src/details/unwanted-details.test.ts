import type { EntryBodies } from '@flux/protocol';
import { beforeEach, expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import { unwantedDetails } from './unwanted-details.ts';

const day = 24 * 60 * 60 * 1000;
const begin = 1_000_000;

let world: AnswersWorld;
let session: string;

const mark = (name: 'place' | 'seen', value: unknown): void => {
  world.append({ kind: 'session.mark', session, body: { name, value } });
};
const set = (name: string, value: unknown): void => {
  world.append({ kind: 'setting', body: { name, value } });
};
const state = (more: Partial<EntryBodies['session.state']> = {}): void => {
  const turn = { id: 't', openedBy: 'message', at: begin, ended: begin, how: 'finished' };
  const body = { run: 'finished', doing: 'none', since: begin, turn, ...more };
  world.append({ kind: 'session.state', session, term: 1, body });
};
const settle = (turn: string | null = 't'): void => {
  mark('place', { place: 'settled', at: begin, turn });
};
// After so many days.
const goes = (days: number): boolean => {
  const now = begin + days * day;
  world.setTime(now);
  const gone = unwantedDetails([session], { store: world.store, now: () => now });
  return gone.includes(session);
};
// The days after which it goes, to the millisecond.
const goesAfter = (days: number): boolean => !goes(days - 1 / day) && goes(days);

beforeEach(async () => {
  world = await answersWorld();
  ({ session } = world);
  state();
});

test('one settled by hand loses them 90 days later', () => {
  settle();
  expect(goesAfter(90)).toBe(true);
});

test('one that was seen settles by itself after 3 days, and loses them 90 days after that', () => {
  mark('seen', 't');
  expect(goesAfter(93)).toBe(true);
});

test('"Keep tool details" and "Settle after" change that', () => {
  mark('seen', 't');
  set('keep-details', 5);
  set('settle-after', 2);
  expect(goesAfter(7)).toBe(true);
  set('settle-after', 'off');
  expect(goes(5000)).toBe(false);
  settle();
  expect(goesAfter(5)).toBe(true);
  set('keep-details', 'forever');
  expect(goes(5000)).toBe(false);
});

test('one that was snoozed settles once that is over', () => {
  mark('seen', 't');
  mark('place', { place: 'snoozed', at: begin, until: begin + 10 * day });
  expect(goesAfter(100)).toBe(true);
});

const open = {
  'nobody has seen how it ended': (): void => {},
  'it has never run': (): void => {
    session = `${world.box.id}-two`;
    const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
    world.append({ kind: 'session.created', session, body });
  },
  'something waits in it': (): void => {
    mark('seen', 't');
    world.append(drafts.queued(session, 'q'));
  },
  'it reports to another': (): void => {
    const body = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: session };
    session = `${world.box.id}-two`;
    world.append({ kind: 'session.created', session, body });
    state();
    mark('seen', 't');
  },
  'it is the Director': (): void => {
    set('director', session);
    settle();
  },
  'it may be the Director': (): void => {
    const body = { agent: 'claude', title: 'x', message: { text: 'x' }, reportsTo: 'director' };
    world.append({ kind: 'session.created', session: `${world.box.id}-lead`, body });
    mark('seen', 't');
  },
  'it works': (): void => {
    settle();
    state({ run: 'working' });
  },
  'it waits for an account': (): void => {
    settle();
    state({ run: 'waiting_for_account' });
  },
  'it moves': (): void => {
    settle();
    state({ doing: 'move' });
  },
  'it came to need someone since': (): void => {
    settle();
    state({ run: 'needs_you', since: begin + 1 });
  },
  'a turn ran since': (): void => {
    settle('before');
  },
  'it still has work in the background': (): void => {
    mark('seen', 't');
    state({ background: [{ id: 'b', title: 'x' }] });
  },
};
test.each(Object.entries(open))('they stay for as long as %s', (_, happen) => {
  happen();
  expect(goes(5000)).toBe(false);
});

test('one that needed someone already when it was settled stays settled', () => {
  state({ run: 'needs_you', since: begin });
  settle();
  expect(goesAfter(90)).toBe(true);
});

test('a deleted one loses them after 7 days, also if they are kept for ever', () => {
  set('keep-details', 'forever');
  world.append({ kind: 'session.deleted', session, body: { deleted: true } });
  expect(goesAfter(7)).toBe(true);
});

test('only what there is, is named, and what the log does not know stays', () => {
  settle();
  const now = begin + 5000 * day;
  const from = { store: world.store, now: () => now };
  expect(unwantedDetails([], from)).toEqual([]);
  expect(unwantedDetails(['unknown'], from)).toEqual([]);
});
