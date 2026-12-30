// @full-writes
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { bell } from '../test/bell.ts';
import { checkApp } from '../test/check-app.ts';
import { never, say } from '../test/running-agent.ts';
import { runs } from '../test/runs.ts';
import { slowAgent } from '../test/slow-agent.ts';
import { wholeBox } from '../test/whole-box.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';

// All of it writes to a real disk, which other programs may keep busy.
const patience = 90_000;
const secret = 'words that only the two of us know';
// What the agent has said, on the newest page.
const saidIn = async (app: CheckApp, session: string): Promise<string[]> =>
  (await app.page(session)).entries.flatMap((one) =>
    one.kind === 'msg.agent' ? [one.body.text] : [],
  );
const echo = scriptedAgent((messages) => messages.map(({ text }) => say(`re: ${text}`)));

test(
  'without an agent a message waits and says why; with one it runs exactly once',
  async () => {
    const whole = await wholeBox();
    const first = await whole.start();
    const app = await checkApp(whole);
    const session = await app.begin(secret);
    expect((await app.row(session)).state).toMatchObject({ run: 'needs_you', why: 'no_agent' });
    await first.close();

    await whole.start(runs(echo));
    const later = await checkApp(whole);
    await later.say(session, 'And this.');
    await later.rest(session, 1);
    expect(await saidIn(later, session)).toEqual([`re: ${secret}`, 're: And this.']);
    expect((await later.row(session)).queued).toBe(0);
    expect(whole.said).toEqual([]);
  },
  patience,
);

test(
  'it stops only when its agents are gone, and what they did last is in the log',
  async () => {
    const whole = await wholeBox();
    const { ring, until } = bell();
    let isGone = false;
    let isEnding = false;
    const working = scriptedAgent(() => [say('I begin.'), { do: 'wait', until: never }]);
    const { agent } = slowAgent(working, async () => {
      isEnding = true;
      ring();
      await until(() => isGone);
    });
    const running = await whole.start(runs(agent));
    const app = await checkApp(whole);
    const session = await app.begin(secret);
    await app.wait('the first words', () => app.bodies('msg.agent', session)[0]);
    let closed = 0;
    // Who asks a second time waits as long.
    const closing = Promise.all(
      [running.close(), running.close()].map(async (close) => {
        await close;
        closed += 1;
      }),
    );
    await until(() => isEnding);
    // The apps are gone by then, and the folder is not free yet.
    await expect(app.rows()).rejects.toThrow('the line closed');
    await expect(whole.start()).rejects.toThrow('another fluxd is running');
    expect(closed).toBe(0);
    isGone = true;
    ring();
    await closing;
    await whole.start();
    const later = await checkApp(whole);
    expect(await saidIn(later, session)).toEqual(['I begin.']);
    expect(whole.said.join('\n')).not.toContain(secret);
  },
  patience,
);

test(
  'two apps that send one command at the same moment both hear of its one result',
  async () => {
    const whole = await wholeBox();
    await whole.start(runs(echo));
    const apps = [await checkApp(whole), await checkApp(whole)];
    const args = { agent: 'claude', title: 'Only one', message: { text: secret } };
    const order = { id: randomUUID(), to: whole.box.id, name: 'session.open', args };
    await Promise.all(apps.map((app) => app.ask('command.send', { ...order, until: 4e12 })));
    const results = await Promise.all(apps.map((app) => app.result(order.id)));
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ state: 'done' });
    expect(await apps[0]?.rows()).toHaveLength(1);
  },
  patience,
);

test(
  'when its clock jumps it goes on, and refuses only what is too late by that clock',
  async () => {
    const whole = await wholeBox();
    // The app sends commands that hold for a minute from its own time.
    let time = 1e12;
    await whole.start({ ...runs(echo), now: () => time });
    const app = await checkApp(whole);
    const session = await app.begin('One');
    await app.rest(session, 1);
    const args = { message: { text: 'Late' }, mode: 'queue' };
    time = 4e12;
    const late = await app.command(session, 'session.send', args);
    expect(await app.result(late)).toMatchObject({ state: 'refused', code: 'expired' });
    time = 1000;
    await app.say(session, 'Two');
    await app.rest(session, 2);
    expect(await saidIn(app, session)).toEqual(['re: One', 're: Two']);
    expect(whole.said).toEqual([]);
  },
  patience,
);
