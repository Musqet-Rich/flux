// @full-writes
import { beforeEach, expect, test, vi } from 'vitest';

import type { AtTerminal } from '../../test/at-terminal.ts';
import { atTerminal } from '../../test/at-terminal.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { Box } from '../open-box.ts';
import { openBox } from '../open-box.ts';
import { relays } from '../relays.ts';
import { serveTerminal } from '../serve-terminal.ts';

const unset = 'http://127.0.0.1:9';
const chosen = 'https://relay.example.com';

let folder = '';
let box: Box;
const fault = vi.fn<(error: unknown) => void>();
beforeEach(async () => {
  folder = await tempFolder();
  box = await openBox(folder);
  fault.mockClear();
  const { store } = box.log;
  const env = { FLUXD_RELAY: unset };
  const close = await serveTerminal({
    folder,
    box,
    store,
    env,
    room: {
      desk: { open: vi.fn<never>(), take: vi.fn<never>(), close: () => {} },
      arrival: { isThere: () => true, within: () => Promise.resolve(true) },
    },
    relays: relays(store, env),
    updates: undefined,
    tell: () => {},
    fault,
    now: () => 1000,
  });
  return () => {
    close();
    box.close();
  };
});

const relay = (...args: readonly string[]): AtTerminal => atTerminal(folder, 'relay', ...args);
const stored = (value: unknown): void => {
  box.log.store.append([{ kind: 'setting', body: { name: 'relays', value } }]);
};
const shown = async (): Promise<string> => {
  const at = relay();
  expect(await at.code).toBe(0);
  return at.screen();
};
const setting = (): unknown =>
  box.log.store.values('setting').find(({ body }) => body.name === 'relays')?.body.value;

test('shows where this box is, and why', async () => {
  const before = await shown();
  expect(before).toContain(`The relay of this box is ${unset}\n`);
  expect(before).toContain('`relays` is not set, so this box goes to its FLUXD_RELAY.');
  stored([chosen]);
  const after = await shown();
  expect(after).toContain(`The relay of this box is ${chosen}\n`);
  expect(after).toContain(`\`relays\` is ${chosen}. It holds for all boxes.\n`);
});

test('of two in the setting this box is at the first, and it says so', async () => {
  stored([chosen, 'https://two.example.com']);
  const screen = await shown();
  expect(screen).toContain(`The relay of this box is ${chosen}\n`);
  expect(screen).toContain(`\`relays\` is ${chosen}, https://two.example.com. It holds`);
  expect(screen).toContain('A box is only at the first relay in it.');
});

test.each([[['ftp://a']], [[]]])(
  'of a setting that is of no use, as %j, it does not say that it holds',
  async (value) => {
    stored(value);
    const screen = await shown();
    expect(screen).toContain(`The relay of this box is ${unset}\n`);
    expect(screen).toContain('is of no use, so this box goes to its FLUXD_RELAY.');
    expect(screen).not.toContain('all boxes');
  },
);

test('what an app stored that is no address is not repeated', async () => {
  const bad = ['https://user:hunter2@relay.example.com', 'https://a.example.com/\u009B\u202E'];
  stored([...bad, chosen]);
  const screen = await shown();
  expect(screen).toContain(
    `is (not an address of a relay), (not an address of a relay), ${chosen}.`,
  );
  expect(screen).not.toMatch(/hunter2|\u009B|\u202E/u);
});

test('sets it after a yes, and clears it after another', async () => {
  const set = relay('set', `${chosen}/`);
  const asked = await set.until('(yes/no)');
  // It is the only record of the way back.
  expect(asked).toContain(`The relay of this box is ${unset}\n`);
  expect(asked).toContain(`\`fluxd relay set ${unset}\``);
  expect(setting()).toBeUndefined();
  set.type('yes');
  expect(await set.code).toBe(0);
  expect(setting()).toEqual([chosen]);
  expect(set.screen()).toContain(`This box is at ${chosen} in a few seconds.`);
  const clear = relay('clear');
  const again = await clear.until('Clear the setting? (yes/no)');
  expect(again).toContain(`This box goes to its FLUXD_RELAY, ${unset}.`);
  expect(again).toContain(`\`fluxd relay set ${chosen}\``);
  clear.type('yes');
  expect(await clear.code).toBe(0);
  expect(setting()).toBeNull();
  expect(clear.screen()).toContain(`This box is at ${unset} in a few seconds.`);
});

test.each([
  ['set', chosen],
  ['clear', undefined],
])('without a yes, %s changes nothing', async (what, address) => {
  const at = relay(...[what, address].filter((arg) => arg !== undefined));
  await at.answer('(yes/no)', 'no');
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain('Nothing was changed.');
  expect(setting()).toBeUndefined();
});

test('what is no address is refused before anything is asked', async () => {
  const at = relay('set', 'http://relay.example.com');
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toMatch(/^that is no address of a relay/u);
  expect(at.screen()).not.toContain('yes/no');
});

test('a limited box shows it, and does not set it', async () => {
  vi.spyOn(box.members, 'isFull').mockReturnValue(false);
  const at = relay('clear');
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toContain('this is a limited box');
  expect(await relay().code).toBe(0);
});

test('on a full disk it says that nothing has changed', async () => {
  const { store } = box.log;
  const append = vi.spyOn(store, 'append');
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  const full = relay('clear');
  await full.answer('(yes/no)', 'yes');
  expect(await full.code).toBe(1);
  expect(full.complaints[0]).toContain('the disk is full');
  expect(fault).not.toHaveBeenCalled();
  append.mockImplementationOnce(() => {
    throw new TypeError('something else');
  });
  const other = relay('clear');
  await other.answer('(yes/no)', 'yes');
  expect(await other.code).toBe(1);
  expect(fault).toHaveBeenCalledOnce();
});
