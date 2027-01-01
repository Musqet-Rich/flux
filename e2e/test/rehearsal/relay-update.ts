import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import type { Page } from '../page.ts';
import type { Containers } from './containers.ts';
import type { Side } from './proxy-lines.ts';

const sides = ['app', 'box'] as const;
// Something that no compression makes small, so that a message with it is known by its size.
const long = randomBytes(500).toString('hex');

export interface Case {
  // Whose connections the proxy ends while both relays are there.
  readonly cut: readonly Side[];
  // Who is at the new relay then, before the old one ends. The others are at the old one.
  readonly moved: readonly Side[];
  // The proxy swallows the last message on its way to the old relay, or all that would tell the app that
  // the box has it.
  readonly swallowed?: 'up' | 'down';
}

export interface Update extends Case {
  readonly image: string;
  // This one takes the place of the one with the number before it.
  readonly number: number;
  // How long both stand side by side, in milliseconds.
  readonly beside: number;
}

export interface Session {
  readonly net: Containers;
  readonly page: Page;
  readonly say: (text: string) => Promise<void>;
  // What the agent has read.
  readonly given: () => Promise<readonly string[]>;
}

// The new relay stands beside the old one for a while, with each side where it should be.
const sideBySide = async (
  { net, page, say }: Session,
  { image, number, cut, moved, swallowed, beside }: Update,
): Promise<{ old: string; where: string }> => {
  const [old, next] = [`relay${String(number - 1)}`, `relay${String(number)}`];
  await net.relay(image, next);
  net.lead(next);
  for (const one of cut) net.cut(one);
  // An app that finds no box at its relay goes and comes again, later each time, so mostly it is nowhere.
  // What counts is where it went last, and that nobody is where they should not be.
  const stand = (): boolean =>
    sides.every((one) => {
      const right = moved.includes(one) ? next : old;
      return net.lines.last(one) === right && net.lines.at(one).every((relay) => relay === right);
    });
  const [ended, there] = [cut, moved].map((all) => all.join(' and ') || 'nobody');
  const where = `cut: ${ended ?? ''}, then at the new one: ${there ?? ''}, all others at the old one`;
  await net.lines.until(stand, where);
  await say(`beside ${String(number)}`);
  // Or what is swallowed could be about this one.
  if (swallowed !== undefined) await page.shows(`re: beside ${String(number)}`);
  await wait(beside);
  assert.ok(stand(), `no longer so: ${where}`);
  return { old, where };
};

// Sends a message, and is back when the old relay can end in the middle of it.
const swallow = async (
  { net, say, given }: Session,
  way: 'up' | 'down',
  { old, text }: { old: string; text: string },
): Promise<void> => {
  net.swallow(way, old);
  await say(text);
  const isGiven = async (): Promise<boolean> => (await given()).includes(text);
  const isOnItsWay = (): boolean => net.lines.swallowed(old) > long.length / 2;
  await net.lines.until(way === 'up' ? isOnItsWay : isGiven, `the message is under way, ${way}`);
  await net.lines.until(() => net.lines.swallowed(old) > 0, `something was swallowed, ${way}`);
  assert.equal(await isGiven(), way === 'down');
};

// Ends the old relay. Gives how long that took.
const end = async ({ net }: Session, old: string): Promise<number> => {
  const took = await net.stop(old);
  const isLeft = (): boolean => sides.every((one) => !net.lines.at(one).includes(old));
  await net.lines.until(isLeft, `nobody is at ${old}, as it was stopped`);
  return took;
};

// One update of the relay, with a message while both are there and one while the old one ends. Gives how
// it went, in words.
export const updateRelay = async (session: Session, update: Update): Promise<string> => {
  const { number, swallowed, beside } = update;
  const { old, where } = await sideBySide(session, update);
  const text = `ending ${String(number)}${swallowed === 'up' ? ` ${long}` : ''}`;
  if (swallowed !== undefined) await swallow(session, swallowed, { old, text });
  const from = performance.now();
  const answered = async (): Promise<number> => {
    if (swallowed === undefined) await session.say(text);
    await session.page.shows(`re: ${text}`);
    return performance.now() - from;
  };
  const [took, gap] = await Promise.all([end(session, old), answered()]);
  return (
    `${where}. Swallowed: ${swallowed ?? 'nothing'}. Side by side for ${String(beside)} ms. The old one ` +
    `took ${String(Math.round(took))} ms to end, and an answer came after ${String(Math.round(gap))} ms`
  );
};
