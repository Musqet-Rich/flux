import { expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { box, result } from '../../test/hand-line.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import { fileParts } from '../files/file-parts.ts';
import type { Place } from '../page/place-address.ts';
import { newSession } from './new-session.ts';

const begin = () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  seam.line.hello();
  const open = vi.fn<(session: string) => void>();
  const place = watched<Place>({ session: undefined, isChat: true });
  const { attached } = fileParts(connection);
  const fresh = newSession({
    connection,
    navigation: { now: place.now, open },
    isPhone: watched(false),
    attached,
  });
  const sent = () =>
    seam.line.asked('command.send').map(({ params }) => params as { id: string; name: string });
  const ends = (id: string | undefined, session: string): void => {
    const body = { id, state: 'done', code: null, answer: { session } };
    seam.line.entries(result(sent().length + 50, body));
  };
  const refuses = (id: string | undefined, code: string): void => {
    seam.line.entries(result(sent().length + 50, { id, state: 'refused', code }));
  };
  const lists = (name: string): void => {
    seam.line.live('session', madeRow(name));
  };
  fresh.draft.set('Go');
  fresh.start(box);
  return { attached, fresh, sent, ends, refuses, lists, open, place };
};

test('while one start is on its way there is no other, whoever asks for it', () => {
  const { fresh, sent } = begin();
  fresh.start(box);
  expect(sent()).toHaveLength(1);
});

test('it is taken back once, however often that is asked', () => {
  const { fresh, sent } = begin();
  fresh.withdraw();
  fresh.withdraw();
  expect(sent().map(({ name }) => name)).toEqual(['session.open', 'cancel']);
});

test('the late answer of an earlier start is not taken for that of the next', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const { fresh, sent, ends, lists, open } = begin();
  vi.advanceTimersByTime(15 * 24 * 3600 * 1000);
  expect(fresh.starting.now()).toMatchObject({ state: 'no_answer' });
  fresh.start(box);
  ends(sent()[0]?.id, idOf('first'));
  lists('first');
  expect(open).not.toHaveBeenCalled();
  expect(fresh.starting.now()).toMatchObject({ is: 'sent', state: 'sending' });
  ends(sent().at(-1)?.id, idOf('next'));
  lists('next');
  expect(open.mock.calls).toEqual([[idOf('next')]]);
  vi.useRealTimers();
});

test('it opens once the list has it, and is on its way until then', () => {
  const { fresh, sent, ends, lists, open } = begin();
  ends(sent()[0]?.id, idOf('new'));
  lists('other');
  expect(open).not.toHaveBeenCalled();
  expect(fresh.starting.now()).toMatchObject({ is: 'sent', state: 'done' });
  expect(fresh.draft.now()).toBe('Go');
  lists('new');
  lists('new');
  expect(open.mock.calls).toEqual([[idOf('new')]]);
  expect([fresh.starting.now().is, fresh.draft.now()]).toEqual(['nothing', '']);
});

test('a list that never has it does not hold the next one up', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const { fresh, sent, ends, open } = begin();
  ends(sent()[0]?.id, idOf('new'));
  vi.advanceTimersByTime(5000);
  expect(open.mock.calls).toEqual([[idOf('new')]]);
  expect(fresh.starting.now()).toEqual({ is: 'nothing' });
  vi.useRealTimers();
});

test('one that begins behind the open settings does not close them', () => {
  const { sent, ends, lists, open, place, fresh } = begin();
  place.set({ ...place.now(), settings: { page: undefined } });
  ends(sent()[0]?.id, idOf('first'));
  lists('first');
  expect(fresh.starting.now()).toEqual({ is: 'nothing' });
  expect(open).not.toHaveBeenCalled();
});

test('the Director in a repo needs a box that has both, or it would get something else', () => {
  const { fresh, sent, refuses } = begin();
  refuses(sent()[0]?.id, 'not_possible');
  const repo = { name: 'web', remote: 'example.com/team/web' };
  fresh.start(box, undefined, { repo, under: { asDirector: { stamp: 4 } } });
  expect(sent().at(-1)).toMatchObject({
    args: { repo, asDirector: { stamp: 4 } },
    needs: ['worktree', 'open-director'],
  });
});

test('with another manager only that goes which was about the manager', () => {
  const { fresh, sent, refuses } = begin();
  refuses(sent()[0]?.id, 'not_possible');
  fresh.under.set('director');
  expect(fresh.starting.now()).toMatchObject({ is: 'refused', code: 'not_possible' });
  fresh.start(box);
  refuses(sent().at(-1)?.id, 'newer');
  fresh.under.set(null);
  expect(fresh.starting.now()).toEqual({ is: 'nothing' });
});
