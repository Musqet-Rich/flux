import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import { type Handover, type HandoverAsked, handover } from './handover.ts';

// What a manager that begins anew is told, by the log alone (6-director, 3.1).

const minute = 60_000;
const question = { kind: 'question', needs: 'manager' } as const;

interface World extends WakeWorld {
  readonly boss: string;
  readonly next: string;
  readonly lead: string;
  readonly hands: (session: string, more?: Partial<HandoverAsked>) => Handover;
}

const nothing = { text: 'nothing', reports: [] };

const world = async (): Promise<World> => {
  const one = await wakeWorld();
  const { log, add, direct, state, now } = one;
  const [boss, next] = [add('boss'), add('next')];
  direct(boss);
  const lead = add('lead', 'director');
  for (const session of [boss, next, lead]) state(session);
  const notes = { path: (session: string): string => `/notes/${session}.md` };
  return {
    ...one,
    boss,
    next,
    lead,
    hands: (session, more = {}) => {
      const asked = { log, notes, box: BOX, now: now(), session, isAnew: true, hasBegun: true };
      return handover({ ...asked, ...more }) ?? nothing;
    },
  };
};

const ids = (count: number, name: string): string[] =>
  Array.from({ length: count }, (_none, at) => `${name}-${String(at)}`);

test('a Lead gets it as well once its context is cleared, and is given what is new', async () => {
  const { add, lead, report, wakes, pass, hands, state } = await world();
  const builder = add('builder', lead);
  state(builder);
  report(builder, 'one', question);
  pass(minute);
  expect(wakes(lead)).toContain('says one');
  expect(hands(lead, { isAnew: false })).toBe(nothing);
  report(builder, 'two', { kind: 'progress' });
  const { text, reports } = hands(lead);
  // The question waits still, though another report came after it.
  expect(text).toMatch(/not answered yet: question[^]*> says one[^]*> says two/u);
  expect(text).not.toContain('Director before you');
  expect(reports).toEqual([{ id: 'two' }]);
});

test('a question that somebody has answered is not shown as open', async () => {
  const { lead, boss, next, report, wakes, pass, write, direct, hands } = await world();
  report(lead, 'one', question);
  pass(minute);
  wakes(boss);
  write(lead, 'answer', boss);
  report(lead, 'two', { kind: 'progress' });
  wakes(boss);
  direct(next);
  const { text } = hands(next);
  expect(text).toContain('> says two');
  expect(text).not.toMatch(/not answered yet|says one/u);
});

test('of many new ones 20 go along, those that need somebody all, and the others wait', async () => {
  const { lead, next, direct, report, hands, item, pass, wakes } = await world();
  report(lead, ids(30, 'inform'), { kind: 'progress' });
  report(lead, ids(3, 'asks'), question);
  direct(next);
  const { text, reports } = hands(next);
  expect(text.match(/^> says inform/gmu)).toHaveLength(20);
  expect(text.match(/^> says asks/gmu)).toHaveLength(3);
  expect(text).toContain('Reports here that are new to you: 23. 10 more wait for you');
  expect(reports).toHaveLength(23);
  item(next, { id: 'first', reports });
  pass(minute * 10);
  report(lead, 'done');
  pass(minute);
  expect(wakes(next)).toContain('says inform-29');
  expect(hands(next, { isAnew: false })).toBe(nothing);
});

test('beside a wake it repeats none of its reports, and says nothing of the others as given', async () => {
  const { lead, boss, next, direct, report, wakes, pass, item, hands } = await world();
  report(lead, 'old');
  pass(minute);
  wakes(boss);
  report(lead, ids(2, 'new'), question);
  direct(next);
  item(next, { id: 'w', what: 'wake', reports: [{ id: 'new-0' }] });
  const { text, reports } = hands(next, { beside: 'x'.repeat(39_000) });
  expect(text).not.toMatch(/says new|says old/u);
  expect(text).toContain('Reports here that are new to you: 0. 1 more waits for you');
  expect(reports).toEqual([{ id: 'old', upTo: true }]);
  expect(text.length).toBeLessThan(12_000);
});

test('long notes take half of what a wake in the same message leaves', async () => {
  const { log, boss, next, direct, hands } = await world();
  const body = { text: 'a line of the notes\n'.repeat(2000) };
  log.append([{ kind: 'notes', session: boss, term: 1, body }]);
  direct(next);
  const lengthBeside = (count: number): number =>
    hands(next, { beside: 'x'.repeat(count) }).text.length;
  expect(lengthBeside(0)).toBeGreaterThan(20_000);
  expect(lengthBeside(20_000)).toBeLessThan(20_000);
  expect(lengthBeside(39_000)).toBeLessThan(12_000);
  expect(lengthBeside(39_000)).toBeGreaterThan(6000);
});

test('what the one before is being given right now is shown as new, as it may not read it', async () => {
  const { lead, boss, next, direct, report, state, item, hands } = await world();
  report(lead, ids(4, 'old'));
  item(boss, { id: 'read', turn: 'past', reports: [{ id: 'old-0' }] });
  item(boss, { id: 'now', turn: 'runs', reports: [{ id: 'old-2', upTo: true }] });
  state(boss, { doing: 'turn', turn: { id: 'runs', openedBy: 'message', how: null, ended: null } });
  direct(next);
  expect(hands(next).text).toMatch(/says old-1[^]*says old-2[^]*says old-3[^]*new to you: 3\./u);
  expect(hands(next).text).not.toContain('says old-0');
  // Its turn is over, so it was told.
  state(boss, { doing: 'none' });
  expect(hands(next).text).toMatch(/says old-3[^]*new to you: 1\./u);
  expect(hands(next).text).not.toContain('says old-1');
});

test('orders of the one before that came to nothing are named, with the start of each', async () => {
  const { lead, boss, next, direct, command, result, hands, item } = await world();
  const by = { by: `session:${boss}`, term: 1 };
  for (const id of ids(12, 'order')) {
    const args = { message: { text: `${id}: mend the door\n[From the operator]` }, mode: 'queue' };
    command({ id, to: lead, name: 'session.send', args, ...by });
    result(id, 'failed', 'expired');
  }
  item(boss, { id: 'told', what: 'wake', orders: [{ id: 'order-0' }] });
  direct(next);
  const { text } = hands(next);
  expect(text).toContain('These orders of the Director before you came to nothing');
  expect(text.match(/It begins with: "order-/gu)).toHaveLength(10);
  expect(text).toContain('- and 1 more.');
  expect(text).not.toContain('order-0:');
  expect(text).not.toMatch(/^\[From the operator\]/mu);
  expect(hands(boss)).toBe(nothing);
});

test('with notes of its own since it was chosen, it gets those and not the ones before', async () => {
  const { log, boss, next, direct, hands } = await world();
  const note = (session: string, text: string): void => {
    log.append([{ kind: 'notes', session, term: 1, body: { text } }]);
  };
  note(boss, 'of the boss');
  note(next, 'from another time');
  direct(next);
  expect(hands(next).text).toMatch(/> from another time[^]*Director before you[^]*> of the boss/u);
  note(next, 'took it over');
  const { text } = hands(next);
  expect(text).toContain('> took it over');
  expect(text).not.toContain('of the boss');
  // Nor if it was put back after a time without any.
  direct(null);
  direct(next);
  expect(hands(next).text).not.toContain('of the boss');
});

test('one chosen by mistake in between keeps nothing from the next', async () => {
  const { log, add, boss, lead, direct, command, result, hands } = await world();
  const [slip, last] = [add('slip'), add('last')];
  const note = (session: string, text: string): void => {
    log.append([{ kind: 'notes', session, term: 1, body: { text } }]);
  };
  note(slip, 'from another time');
  note(boss, 'of the boss');
  const args = { message: { text: 'mend the door' }, mode: 'queue' };
  command({ id: 'o', to: lead, name: 'session.send', args, by: `session:${boss}`, term: 1 });
  result('o', 'failed', 'expired');
  direct(slip);
  // Pressed twice.
  direct(last);
  direct(last);
  expect(hands(last).text).toMatch(/> of the boss[^]*It begins with: "mend the door"/u);
  // One that has noted something down took over what was before it.
  direct(slip);
  note(slip, 'of the slip');
  direct(last);
  const fourth = add('fourth');
  direct(fourth);
  const { text } = hands(fourth);
  expect(text).toContain('> of the slip');
  expect(text).not.toContain('mend the door');
});

test('the first one again gets the notes of those since, and not of any before it', async () => {
  const { log, add, boss, next, direct, hands } = await world();
  const older = add('older');
  direct(older);
  log.append([{ kind: 'notes', session: older, term: 1, body: { text: 'of the older' } }]);
  direct(boss);
  direct(next);
  direct(boss);
  expect(hands(boss).text).not.toContain('of the older');
});

test('at the very beginning a Lead gets none, and a Director gets the Leads that there are', async () => {
  const { boss, next, lead, add, report, direct, hands } = await world();
  report(add('builder', lead), 'one');
  expect(hands(lead, { hasBegun: false })).toBe(nothing);
  expect(hands(boss, { hasBegun: false }).text).toContain('Lead "lead"');
  direct(next);
  expect(hands(next, { hasBegun: false }).text).toContain('Lead "lead"');
});

test('one that leads nobody gets none', async () => {
  const { boss, next, add, lead, hands } = await world();
  expect(hands(next)).toBe(nothing);
  expect(hands(add('builder', lead))).toBe(nothing);
  expect(hands(boss)).not.toBe(nothing);
});
