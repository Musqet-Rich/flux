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
  const close = await serveTerminal({
    folder,
    box,
    desk: { open: vi.fn<never>(), take: vi.fn<never>(), close: () => {} },
    relays: relays(box.log.store, { FLUXD_RELAY: unset }),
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
const setting = (): unknown =>
  box.log.store.values('setting').find(({ body }) => body.name === 'relays')?.body.value;

test('shows where this box is, and whether that is the setting', async () => {
  const before = relay();
  expect(await before.code).toBe(0);
  expect(before.screen()).toContain(`The relay of this box is ${unset}\n`);
  expect(before.screen()).toContain('`relays` is not set');
  const value = [chosen, 'https://two.example.com'];
  box.log.store.append([{ kind: 'setting', body: { name: 'relays', value } }]);
  const after = relay();
  await after.code;
  expect(after.screen()).toContain(`is ${chosen}, then https://two.example.com\n`);
  expect(after.screen()).toContain(`\`relays\` is ${JSON.stringify(value)}`);
});

test('a setting that is of no use is shown as it is, and what holds instead', async () => {
  box.log.store.append([{ kind: 'setting', body: { name: 'relays', value: ['ftp://a'] } }]);
  const at = relay();
  await at.code;
  expect(at.screen()).toContain(`The relay of this box is ${unset}\n`);
  expect(at.screen()).toContain('`relays` is ["ftp://a"]');
});

test('sets it after a yes, and clears it after another', async () => {
  const set = relay('set', `${chosen}/`);
  expect(await set.until('(yes/no)')).toContain('no app reaches them any more');
  expect(setting()).toBeUndefined();
  set.type('yes');
  expect(await set.code).toBe(0);
  expect(setting()).toEqual([chosen]);
  expect(set.screen()).toContain(`This box is at ${chosen} in a few seconds.`);
  const clear = relay('clear');
  await clear.answer('Clear the setting? (yes/no)', 'yes');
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
