import type { QueueItem } from '@flux/protocol';
import { writeFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';

import { givingWorld, type GivingWorld, minute } from '../../test/giving-world.ts';

// What another session gets that is made the Director (6-director, 3.1), on a real box.

const urgent = { kind: 'question', needs: 'manager' } as const;
const hour = 60 * minute;

interface World extends GivingWorld {
  readonly next: string;
  // The operator writes to it, and its turn is over. Gives back what its agent got.
  readonly say: (session: string, text?: string) => Promise<string>;
  readonly note: (session: string, text: string) => void;
  // What its items name, the oldest first. One that is "up to and including" has a `+` behind it.
  readonly named: (session: string) => string[][];
}

const nameOf = ({ id, upTo }: { id: string; upTo?: boolean | null | undefined }): string =>
  upTo === true ? `${id}+` : id;
const namesIn = ({ reports }: QueueItem): string[] => (reports ?? []).map((one) => nameOf(one));

// The Director was given two reports of its Lead, and another session is at rest.
const world = async (): Promise<World> => {
  const one = await givingWorld();
  const { box, boss, lead, add, state, report, pass, woken, read } = one;
  const next = add('next');
  for (const session of [boss, next]) state(session);
  report('stuck', urgent, lead);
  report('later', { kind: 'progress' }, lead);
  pass(minute);
  await woken(1, boss);
  return {
    ...one,
    next,
    say: async (session, text = 'Hello.') => {
      const before = box().bodies('turn.ended', session).length;
      box().send(session, text);
      await box().turns(session, before + 1);
      return read.at(-1) ?? '';
    },
    note: (session, text) => {
      writeFileSync(`${box().folder}/notes/${session}.md`, text);
    },
    named: (session) =>
      box()
        .store.values('queue', session)
        .toSorted((a, b) => a.stamp - b.stamp)
        .filter(({ body }) => body.status === 'given')
        .map(({ body }) => namesIn(body))
        .filter((names) => names.length > 0),
  };
};

test('it gets the notes, the team and the reports once, in front of the words of the operator', async () => {
  const { boss, next, direct, say, note, named, report, lead } = await world();
  note(boss, 'The door is open.');
  report('fresh', { kind: 'progress' }, lead);
  direct(next);
  const got = await say(next);
  expect(got).toMatch(
    /^\[From Flux\]\n\nThe operator wrote to you\.[^]*You are the Director\.[^]*notes of the Director before you[^]*> The door is open\.[^]*Your team now[^]*\n\n\[From the operator\]\n\nHello\.$/u,
  );
  expect(got).toContain('not answered yet: question');
  expect(got).toContain('> says stuck');
  expect(got).toContain('> says fresh');
  expect(named(next)).toEqual([['fresh+']]);
  expect(await say(next)).toBe('[From the operator]\n\nHello.');
});

test('it is woken by nothing that the one before knew, and by what is new with all the rest', async () => {
  const { next, direct, pass, report, lead, wakes, woken, read, named } = await world();
  direct(next);
  pass(hour);
  expect(wakes(next)).toEqual([]);
  report('news', { kind: 'done' }, lead);
  pass(minute);
  await woken(1, next);
  expect(read.at(-1)).toMatch(
    /You are the Director\.[^]*> says stuck[^]*\n\n\[From Flux\]\n\n[^]*> says news$/u,
  );
  expect(named(next)).toEqual([['news', 'later+']]);
  // The wake says it, so what stands before it does not.
  expect(read.at(-1)?.match(/> says news/gu)).toHaveLength(1);
});

test('the first one again gets only what came since', async () => {
  const { boss, next, direct, say, report, lead, named } = await world();
  direct(next);
  report('second', { kind: 'progress' }, lead);
  await say(next);
  direct(boss);
  report('third', { kind: 'progress' }, lead);
  const got = await say(boss);
  expect(got).toContain('> says third');
  expect(named(boss).at(-1)).toEqual(['third+']);
  expect(await say(boss)).not.toContain('Your team now');
});

test('the same one chosen again changes nothing', async () => {
  const { boss, direct, say } = await world();
  await say(boss);
  direct(boss);
  expect(await say(boss)).toBe('[From the operator]\n\nHello.');
});

test('of 40,000 characters in front of them the words of the operator are named first', async () => {
  const { boss, next, direct, say, note, report, lead, named } = await world();
  note(boss, 'the door\n'.repeat(4000));
  const long = Array.from({ length: 12 }, (_none, at) => `long-${String(at)}`);
  for (const id of long) report(id, { ...urgent, status: 'x'.repeat(3500) }, lead);
  direct(next);
  const got = await say(next, 'Stop it all.');
  expect(got.length).toBeGreaterThan(35_000);
  // With the card.
  expect(got.length).toBeLessThan(43_500);
  expect(got).toMatch(
    /^\[From Flux\]\n\nThe operator wrote to you\. Their words stand at the very end of this message, below the line \[From the operator\], and they come first\./u,
  );
  expect(got.endsWith('\n\n[From the operator]\n\nStop it all.')).toBe(true);
  expect(got.match(/^\[From the operator\]$/gmu)).toHaveLength(1);
  // Those that had no room wait.
  expect(named(next).flat().length).toBeLessThan(12);
  expect(got).toMatch(/[1-9]\d* more waits? for you/u);
});

test('a wake that comes back unread to the one before wakes the next one', async () => {
  const start = Promise.withResolvers<void>();
  const { box, boss, lead, add, state, report, pass, direct, wakes, woken } = await givingWorld({
    starting: vi
      .fn<() => Promise<void>>(() => Promise.resolve())
      .mockReturnValueOnce(start.promise),
  });
  const next = add('next');
  for (const session of [boss, next]) state(session);
  report('stuck', urgent, lead);
  pass(minute);
  await box().until(() => wakes(boss).length === 1);
  direct(next);
  pass(minute);
  expect(wakes(next)).toEqual([]);
  start.reject(new Error('it did not start'));
  await box().until(() => wakes(boss)[0]?.status === 'removed');
  pass(minute);
  await woken(1, next);
  expect(namesIn(wakes(next)[0] as QueueItem)).toContain('stuck');
});

test('without a Director reports wait, and the next one gets them all', async () => {
  const { next, direct, say, report, lead, pass, wakes, named } = await world();
  direct(null);
  report('alone', urgent, lead);
  pass(hour);
  expect(wakes(next)).toEqual([]);
  direct(next);
  expect(await say(next)).toContain('> says alone');
  expect(named(next)).toEqual([['alone+']]);
});

test('a command goes alone, and the message after it has the rest', async () => {
  const { next, direct, say } = await world();
  direct(next);
  expect(await say(next, '/review')).toBe('/review');
  expect(await say(next)).toContain('> says stuck');
});

test('after a clear the Director gets its team again, and what is new counts as given', async () => {
  const { box, boss, say, report, lead, named, note } = await world();
  await say(boss);
  note(boss, 'The door is open.');
  report('fresh', { kind: 'progress' }, lead);
  box().command('session.clear', {}, { to: boss });
  const got = await say(boss);
  expect(got).toMatch(
    /your notes from before[^]*> The door is open\.[^]*> says stuck[^]*> says fresh/u,
  );
  expect(named(boss).at(-1)).toEqual(['fresh']);
});
