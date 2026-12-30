import { expect, test } from 'vitest';

import { managedIn } from '../../test/managed-in.ts';
import { type PayingBox, payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { Script } from '../agent/script.ts';

// What waits behind work that may cost money does not have fluxd try that work for ever, and nothing that
// Flux sends by itself asks for more tries (5-accounts, 3.4).

const { api, pick, idOf } = signIns;
const minute = 60_000;
const failing: Script = () => [
  { do: 'end-turn', as: { how: 'out', why: 'service', reason: 'Out of reach.' } },
];

interface World {
  readonly box: PayingBox['box'];
  readonly session: string;
  readonly order: (text: string) => string;
  // As Flux puts it there.
  readonly news: (what: string) => void;
  // What its Lead was told, but for the first, which says that the service failed and is tried again.
  readonly told: () => string[];
  // Passes the pauses until so many turns are over.
  readonly until: (turns: number) => Promise<void>;
  // A look after an hour, and nothing begins.
  readonly rests: () => void;
}

// A Builder on an account that is paid by use, whose every turn the service ends, but for these.
const world = async (...good: readonly number[]): Promise<World> => {
  let turns = 0;
  const script: Script = (...all) => {
    turns += 1;
    return good.includes(turns) ? [] : failing(...all);
  };
  const { box, pass } = await payingBox(api, script);
  const { session, order, reports } = managedIn(box);
  order('begin');
  await waits(box, session, 'no_account');
  const look = (time: number): void => {
    pass(time);
    box.sessions.look();
  };
  const until = async (count: number): Promise<void> => {
    const { length } = box.bodies('turn.ended', session);
    if (length >= count) return;
    await box.turns(session, length + 1);
    look(5 * minute);
    await until(count);
  };
  return {
    box,
    session,
    order,
    until,
    told: () =>
      reports()
        .slice(1)
        .map(({ code, needs, status }) => `${String(code)} ${needs}: ${status}`),
    news: (what) => {
      const item = { from: 'flux', what, mode: 'queue', status: 'waiting' } as const;
      const body = { id: crypto.randomUUID(), ...item, message: { text: 'news' } };
      box.store.append([{ kind: 'queue', session, term: 1, body }]);
    },
    rests: () => {
      look(60 * minute);
      expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'service', doing: 'none' });
      expect(box.queue(session)).toEqual([]);
    },
  };
};

const openedBy = ({ box, session }: World): string[] => {
  const items = box.bodies('queue', session);
  const what = new Map(items.map((one) => [one.id, one.what ?? 'order']));
  return box.bodies('msg.user', session).map(({ id }) => what.get(id) ?? '');
};
const tried = ['carry_on', 'carry_on'];

test.each(['wake', 'pull_request', 'weather'])(
  '%s behind that work gets one try, and starts no count',
  async (what) => {
    const its = await world();
    its.news(what);
    pick(its.box, idOf(api));
    its.box.sessions.look();
    await its.until(4);
    its.rests();
    expect(openedBy(its)).toEqual(['order', ...tried, what]);
    // Nor once it is over.
    its.news(what);
    its.box.sessions.look();
    await its.until(5);
    its.rests();
    expect(openedBy(its)).toHaveLength(5);
  },
);

test('an order behind it is tried as often as the first', async () => {
  const its = await world();
  its.order('next');
  pick(its.box, idOf(api));
  its.box.sessions.look();
  await its.until(6);
  its.rests();
  expect(openedBy(its)).toEqual(['order', ...tried, 'order', ...tried]);
});

const left = expect.stringMatching(
  /^service manager: .*does not try its last work again/u,
) as string;
const over = expect.stringMatching(/^service manager: .*three turns in a row/u) as string;

test('its Lead hears that the work is left, though something else goes next', async () => {
  const its = await world(4);
  its.news('pull_request');
  pick(its.box, idOf(api));
  its.box.sessions.look();
  await its.until(3);
  // What waits may still be taken away, and then nothing else would ever say so.
  expect(its.box.state(its.session)).toMatchObject({ run: 'needs_you', why: 'service' });
  await its.until(4);
  expect(its.told()).toEqual([left, expect.stringMatching(/^no_report none/u)]);
  expect(its.box.state(its.session)).toMatchObject({ run: 'finished', why: null });
});

test('and of an order behind it, once that is tried in vain as well', async () => {
  const its = await world();
  its.order('next');
  pick(its.box, idOf(api));
  its.box.sessions.look();
  await its.until(6);
  its.rests();
  expect(its.told()).toEqual([left, over]);
});

test('a turn that went well ends the count, also one that Flux sent', async () => {
  const its = await world(4);
  pick(its.box, idOf(api));
  its.box.sessions.look();
  await its.until(3);
  its.rests();
  its.news('wake');
  its.box.sessions.look();
  await its.until(4);
  its.news('wake');
  its.box.sessions.look();
  await its.until(7);
  its.rests();
  expect(openedBy(its)).toEqual(['order', ...tried, 'wake', 'wake', ...tried]);
});
