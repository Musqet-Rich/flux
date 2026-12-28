import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '4-session-life, 3.3';
const needs = 'turns';

// One steer after each piece of text, as any of them may be the last of its turn. Gives back the ids.
const steerOnEach = async (
  app: CheckApp,
  session: string,
  left = 8,
  done = 0,
): Promise<string[]> => {
  if (left === 0) return [];
  await app.wait('a piece of text', () => app.bodies('msg.agent', session)[done]);
  const id = await app.say(session, `Steer ${String(done + 1)}`, 'steer');
  return [id, ...(await steerOnEach(app, session, left - 1, done + 1))];
};

export const steerChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a steer is read once, also one that comes as its turn ends', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const steers = await steerOnEach(app, session);
      const read = (): string[] => app.bodies('turn.ended', session).flatMap((ended) => ended.read);
      await app.wait('a turn that has read each steer', () =>
        steers.every((id) => read().includes(id)) ? true : undefined,
      );
      const all = read();
      must(new Set(all).size === all.length, 'no message is read twice');
      must((await app.row(session)).queued === 0, 'nothing is left in the queue');
    },
  ),

  sharedCheck(
    { section, name: 'a turn that opens takes all steers that wait, in order', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.running(session);
      // At once, so that the agent has no time to read the steers. Those it has not read wait again.
      const steers = ['S1', 'S2', 'S3'].map((text) => app.say(session, text, 'steer'));
      const [first, second] = await Promise.all([
        app.say(session, 'Q1'),
        // Long, or its turn could be over before Q1 is sent now.
        app.say(session, bench.long),
        app.done(session, 'session.stop', { turn }),
        ...steers,
      ]);
      const before = app.bodies('msg.user', session).length;
      await app.done(session, 'queue.now', { message: second });
      await app.wait('the message sent now', () =>
        app
          .bodies('msg.user', session)
          .slice(before)
          .find(({ id }) => id === second),
      );
      await app.done(session, 'queue.now', { message: first });
      await app.say(session, 'S4', 'steer');
      const given = await app.wait('the last steer', () => {
        const texts = app.bodies('msg.user', session).map(({ text }) => text);
        return texts.includes('S4') ? texts.slice(before) : undefined;
      });
      const right = ['S1', 'S2', 'S3', bench.long, 'Q1', 'S4'].filter(
        (text) => !text.startsWith('S') || given.includes(text),
      );
      must(given.join() === right.join(), 'none gets before one that waited longer');
    },
  ),
];
