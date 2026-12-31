import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';

// When a manager is not woken at all, whatever waits for it (6-director, 3.3).

const second = 1000;

interface World extends WakeWorld {
  readonly lead: string;
}

// A Lead with a question that waits for it.
const world = async (): Promise<World> => {
  const all = await wakeWorld();
  const lead = all.add('lead', 'director');
  all.state(lead);
  all.report(all.add('builder', lead), 'one', { kind: 'question', needs: 'manager' });
  all.pass(60 * second);
  return { ...all, lead };
};
const wake = { do: 'wake', holds: { reports: ['one'] } };
const nothing = { do: 'nothing' };

test('it is woken as it stands', async () => {
  const { lead, asks } = await world();
  expect(asks(lead)).toMatchObject(wake);
});

test('it is due without an account as well, as only the look before a turn knows of one', async () => {
  const { state, lead, asks } = await world();
  state(lead, { run: 'waiting_for_account' });
  expect(asks(lead)).toMatchObject(wake);
});

test.each<[string, (world: World) => void]>([
  [
    'in a turn',
    ({ state, lead }) => {
      state(lead, { run: 'working', doing: 'turn' });
    },
  ],
  [
    'with an order that waits',
    ({ item, lead }) => {
      item(lead, { id: 'x', status: 'waiting' });
    },
  ],
  [
    'with something held',
    ({ item, lead }) => {
      item(lead, { id: 'x', status: 'held' });
    },
  ],
  [
    'once it is settled',
    ({ settle, lead }) => {
      settle(lead);
    },
  ],
  [
    'once it is deleted',
    ({ erase, lead }) => {
      erase(lead);
    },
  ],
])('not %s', async (_, happens) => {
  const all = await world();
  happens(all);
  expect(all.asks(all.lead)).toEqual(nothing);
});

test('a message whose files are not here does not hold it up, and it does once they are', async () => {
  const { lead, item, files, asks } = await world();
  const picture = { id: 'a-file', name: 'a.png', size: 5, mime: 'image/png' };
  item(lead, {
    id: 'x',
    from: 'operator',
    status: 'waiting',
    message: { text: 'See this.', attachments: [picture] },
  });
  expect(asks(lead)).toMatchObject(wake);
  files.add(picture.id);
  expect(asks(lead)).toEqual(nothing);
});

test('something that is only to be known does not hold it up', async () => {
  const { lead, item, asks } = await world();
  item(lead, { id: 'x', status: 'waiting', onlyToKnow: true });
  expect(asks(lead)).toMatchObject(wake);
});

test.each([
  ['the operator', []],
  ['its own manager', ['boss']],
])('not once it was stopped by %s, until somebody writes to it', async (_, managers) => {
  const { lead, add, stop, ended, write, pass, asks } = await world();
  const by = managers.map((one) => add(one));
  stop(lead, 'a-turn', ...by);
  ended(lead, 'a-turn', 'stopped');
  pass(3600 * second);
  expect(asks(lead)).toEqual(nothing);
  write(lead, 'm');
  expect(asks(lead)).toMatchObject(wake);
});

test('one that asked the operator something is still told what needs somebody', async () => {
  const { lead, state, asks } = await world();
  state(lead, { run: 'needs_you', why: 'question' });
  expect(asks(lead)).toMatchObject(wake);
});

test('not after three turns that failed alike, and after two or for another reason', async () => {
  const { lead, state, ended, asks } = await world();
  state(lead, { run: 'needs_you', why: 'failed' });
  ended(lead, 'a', 'failed', 'other');
  ended(lead, 'b', 'failed', 'same');
  ended(lead, 'c', 'failed', 'same');
  expect(asks(lead)).toMatchObject(wake);
  // These neither count nor end the row.
  ended(lead, 'lost', 'out', 'same');
  ended(lead, 'cut', 'cut');
  expect(asks(lead)).toMatchObject(wake);
  ended(lead, 'd', 'failed', 'same');
  expect(asks(lead)).toEqual(nothing);
  ended(lead, 'e', 'finished');
  expect(asks(lead)).toMatchObject(wake);
});

test('nobody who is not there, or leads nobody', async () => {
  const { add, state, asks } = await world();
  const alone = add('alone');
  state(alone);
  expect([asks(alone), asks('nobody')]).toEqual([nothing, nothing]);
});

test('the Director hears of its Leads, even if it was settled before it became that', async () => {
  const { lead, add, direct, state, settle, report, pass, asks } = await world();
  const boss = add('boss');
  state(boss);
  settle(boss);
  direct(boss);
  report(lead, 'of-the-lead');
  pass(5 * second);
  expect(asks(boss)).toMatchObject({ do: 'wake', holds: { reports: ['of-the-lead'] } });
});

test('a Director not for its order that came to nothing, once another is Director', async () => {
  const { add, state, direct, command, result, pass, asks, lead } = await world();
  const [boss, next] = [add('boss'), add('next')];
  state(boss);
  direct(boss);
  command({ id: 'late', to: lead, name: 'session.stop', by: `session:${boss}`, term: 1 });
  result('late', 'refused');
  pass(60 * second);
  expect(asks(boss)).toMatchObject({ do: 'wake', holds: { orders: ['late'] } });
  direct(next);
  expect(asks(boss)).toEqual(nothing);
});
