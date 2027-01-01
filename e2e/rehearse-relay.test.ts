import assert from 'node:assert/strict';
import { test } from 'node:test';

import { containers } from './test/rehearsal/containers.ts';
import { makeImage } from './test/rehearsal/image.ts';
import { type Case, type Session, updateRelay } from './test/rehearsal/relay-update.ts';
import { inSession } from './test/rehearsal/relayed.ts';
import { releasing } from './test/rehearsal/releasing.ts';
import { steps } from './test/steps.ts';

// The relay of a release behind a proxy with HTTPS, and what an app and a box see of its update: the new
// container runs beside the old one for a while, and new connections go to the new one. Which side is
// there already when the old one ends is a matter of chance, so each case is played. So is a message that
// is under way at that moment: the proxy swallows it (`up`), or the box has it and the proxy swallows
// what would tell the app so (`down`). The app has to send either again, and it may count only once.

const limit = { timeout: 900_000 };
// How long both stand side by side, in milliseconds.
const beside = Number(process.env['FLUX3_BESIDE'] ?? 10_000);
const cases: readonly Case[] = [
  { cut: [], moved: [], swallowed: 'up' },
  { cut: [], moved: [], swallowed: 'down' },
  { cut: [], moved: [] },
  // The app finds no box there, and goes on trying until the old relay ends.
  { cut: ['app'], moved: ['app'] },
  // The old relay tells the app that its box is gone, so it comes after it at once.
  { cut: ['box'], moved: ['app', 'box'] },
  { cut: ['app', 'box'], moved: ['app', 'box'] },
];

await test(
  'each message arrives once, wherever it is when the old relay ends',
  limit,
  async (t) => {
    const world = await releasing.begin(t);
    const imageOf = async (version: string): Promise<string> => {
      world.versions.add(version);
      return (await makeImage(t, world, `v${version}`)).image;
    };
    const images = [await imageOf('3.0.0-rc.901'), await imageOf('3.0.0-rc.902')];
    const net = containers.start(t, world.folder);
    await net.relay(images[0] ?? '', 'relay0');
    net.lead('relay0');
    const { box, page } = await inSession(t, net.address, world.certificate);
    const sent = ['begin'];
    const session: Session = {
      net,
      page,
      say: async (text) => {
        sent.push(text);
        await steps.send(page, text);
      },
      given: async () => (await box.read()).map(({ text }) => text),
    };
    for (const [at, one] of cases.entries()) {
      const number = at + 1;
      const image = images[number % 2] ?? '';
      // oxlint-disable-next-line no-await-in-loop -- one update after the other
      t.diagnostic(await updateRelay(session, { ...one, image, number, beside }));
    }
    // Whatever is sent again goes before this one, so one that counts twice has done so by then.
    await session.say('the last one');
    await page.shows('re: the last one');

    // In what the agent was given, and on the screen after the page was loaded anew.
    assert.deepEqual(await session.given(), sent);
    await page.reload();
    const chat = await steps.chatOf(page, sent.length * 2);
    assert.deepEqual(
      chat.toSorted(),
      sent.flatMap((one) => [`You: ${one}`, `Agent: re: ${one}`]).toSorted(),
    );
  },
);
