// @full-writes
import { randomUUID } from 'node:crypto';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { atTerminal } from '../test/at-terminal.ts';
import { checkApp } from '../test/check-app.ts';
import { wholeBox } from '../test/whole-box.ts';
import { RelayLine } from './connection/relay-line.ts';
import { logs } from './log/test/logs.ts';
import { openBox } from './open-box.ts';
import { startBox } from './start-box.ts';

// All of it writes to a real disk, which other programs may keep busy.
const patience = 90_000;
// It takes four times as much as `URL` writes it, which is more than an entry can hold.
const long = `https://${'ü.'.repeat(1000)}example`;

const setRelays = async (app: CheckApp, value: unknown, stamp: number | null): Promise<void> => {
  await app.parts('value.set', { kind: 'setting', body: { name: 'relays', value }, stamp });
};
const relaysIn = async (folder: string): Promise<{ stamp: number; value: unknown }> => {
  const box = await openBox(folder);
  const [setting] = box.log.store.values('setting');
  box.close();
  return { stamp: setting?.stamp ?? 0, value: setting?.body.value };
};
// Of each log of this box, what is in it.
const kindsIn = async (folder: string): Promise<string[][]> => {
  const box = await openBox(folder);
  const { store } = box.log;
  const kinds = Object.keys(store.held()).map((log) =>
    store.after(log, 0).map((text) => (JSON.parse(text) as { kind: string }).kind),
  );
  box.close();
  return kinds;
};
const write = async (app: CheckApp, session: string): Promise<void> => {
  const args = { message: { text: 'more' }, mode: 'queue' };
  const order = { id: randomUUID(), to: session, name: 'session.send', args, until: 4e12 };
  await app.parts('command.send', order);
  expect(await app.result(order.id)).toMatchObject({ state: 'done' });
};

test(
  'an address that no entry can hold stops nothing, and can be put right, also after a restart',
  async () => {
    const whole = await wholeBox();
    const first = await whole.start();
    const app = await checkApp(whole);
    const session = await app.begin('one');
    await setRelays(app, [long], null);
    await write(app, session);
    await first.close();
    const set = await relaysIn(whole.folder);
    expect(set.value).toEqual([long]);

    const second = await whole.start();
    const later = await checkApp(whole);
    await write(later, session);
    await setRelays(later, null, set.stamp);
    await write(later, session);
    await second.close();
    expect(await relaysIn(whole.folder)).toMatchObject({ value: null });
  },
  patience,
);

test(
  'after a start with a full disk, what this box is comes before anything else',
  async () => {
    const whole = await wholeBox();
    logs.edit(
      whole.folder,
      "CREATE TRIGGER full BEFORE INSERT ON entries BEGIN SELECT RAISE(ABORT, 'full'); END",
    );
    const running = await whole.start({ name: () => Promise.resolve('Harbour') });
    expect(whole.said).toEqual([expect.stringMatching(/^what this box is could not be written/u)]);
    logs.edit(whole.folder, 'DROP TRIGGER full');
    const app = await checkApp(whole);
    await app.begin('one');
    await running.close();
    const written = (await kindsIn(whole.folder)).filter((kinds) => kinds.includes('command'));
    expect(written).toEqual([expect.arrayContaining(['command'])]);
    expect(written[0]?.[0]).toBe('box.info');
  },
  patience,
);

test(
  'after a start with a full disk, the relay command does not write before it either',
  async () => {
    const whole = await wholeBox();
    logs.edit(
      whole.folder,
      "CREATE TRIGGER full BEFORE INSERT ON entries BEGIN SELECT RAISE(ABORT, 'full'); END",
    );
    const running = await whole.start();
    logs.edit(whole.folder, 'DROP TRIGGER full');
    const at = atTerminal(whole.folder, 'relay', 'clear');
    await at.answer('(yes/no)', 'yes');
    expect(await at.code).toBe(0);
    await running.close();
    expect(await kindsIn(whole.folder)).toContainEqual(['box.info', 'setting']);
  },
  patience,
);

test(
  'an end that goes wrong keeps none of the others, so the folder is free',
  async () => {
    const whole = await wholeBox();
    const { home, relay, said } = whole;
    const warn = (what: unknown): void => {
      said.push(String(what));
    };
    const running = await startBox({
      env: { FLUXD_RELAY: relay.url.origin },
      home,
      warn,
      fault: warn,
    });
    const ending = vi.spyOn(RelayLine.prototype, 'close').mockImplementationOnce(() => {
      throw new TypeError('it will not end');
    });
    onTestFinished(() => {
      ending.mockRestore();
    });
    await expect(running.close()).rejects.toThrow('it will not end');
    const [line] = ending.mock.contexts as RelayLine[];
    line?.close();
    await (await whole.start()).close();
  },
  patience,
);
