import { onTestFinished, expect, test, vi } from 'vitest';

import { boxLog } from '../test/box-log.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { Draft, LogStore } from './log/log-store.ts';
import type { BoxInfo } from './say-box-info.ts';
import { sayBoxInfo } from './say-box-info.ts';

const setting: Draft = { kind: 'setting', body: { name: 'settle-after', value: 5 } };

const oneRelay = (): string[] => ['http://127.0.0.1:9'];

interface World {
  store: LogStore;
  disk: { isFull: boolean };
  relays: string[];
  warnings: string[];
  say: () => BoxInfo;
  // Of all that was written, in order.
  kinds: () => string[];
  infos: () => unknown[];
}

const world = async (): Promise<World> => {
  const { store } = boxLog(await tempFolder(), () => 1000);
  onTestFinished(store.close);
  const disk = { isFull: false };
  const relays = ['http://127.0.0.1:9'];
  const warnings: string[] = [];
  const written = (): { kind: string; body: unknown }[] =>
    store.after(store.log, 0).map((text) => JSON.parse(text) as { kind: string; body: unknown });
  const limited: LogStore = {
    ...store,
    append: (drafts) => {
      if (disk.isFull) throw new DiskFullError(new Error('made up'));
      return store.append(drafts);
    },
  };
  return {
    store,
    disk,
    relays,
    warnings,
    say: () =>
      sayBoxInfo({
        store: limited,
        version: '3.0.0',
        features: ['x'],
        relays: () => relays,
        warn: (sentence) => {
          warnings.push(sentence);
        },
      }),
    kinds: () => written().map(({ kind }) => kind),
    infos: () => written().flatMap(({ kind, body }) => (kind === 'box.info' ? [body] : [])),
  };
};

test('says at once what this box is', async () => {
  const { say, infos } = await world();
  say();
  expect(infos()).toEqual([{ version: '3.0.0', features: ['x'], relays: ['http://127.0.0.1:9'] }]);
});

test('says what its computer is called, also with an address that cannot be told', async () => {
  const { store, infos } = await world();
  const relays = [`https://${'a'.repeat(3000)}.example.com`];
  const options = { store, name: 'harbour', version: '3.0.0', features: [], warn: (): void => {} };
  sayBoxInfo({ ...options, relays: () => relays });
  expect(infos()).toEqual([{ name: 'harbour', version: '3.0.0', features: [] }]);
});

test('with a full disk it goes on, and nothing gets into the log before it', async () => {
  const { say, disk, warnings, kinds } = await world();
  disk.isFull = true;
  const { store } = say();
  expect(warnings).toHaveLength(1);
  expect(() => store.append([setting])).toThrow(DiskFullError);
  disk.isFull = false;
  store.append([setting]);
  store.append([setting]);
  expect(kinds()).toEqual(['box.info', 'setting', 'setting']);
});

test('an address that cannot be told keeps nobody from writing, and is said once', async () => {
  const { say, relays, warnings, kinds, infos } = await world();
  relays[0] = `https://${'a'.repeat(3000)}.example.com`;
  const { store } = say();
  store.append([setting]);
  store.append([setting]);
  expect(kinds()).toEqual(['box.info', 'setting', 'setting']);
  expect(infos()).toEqual([{ version: '3.0.0', features: ['x'] }]);
  expect(warnings).toEqual([expect.stringMatching(/^the setting `relays` has an address/u)]);
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  expect(infos().at(-1)).toMatchObject({ relays: ['http://127.0.0.1:10'] });
});

test('a disk that is full for a moment is not taken for a wrong address', async () => {
  const { store, warnings, infos } = await world();
  const append = vi.fn<LogStore['append']>(store.append);
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  const warn = (sentence: string): void => {
    warnings.push(sentence);
  };
  const box = { version: '3.0.0', features: [], relays: oneRelay, warn };
  sayBoxInfo({ ...box, store: { ...store, append } }).store.append([setting]);
  expect(infos()).toEqual([{ version: '3.0.0', features: [], relays: oneRelay() }]);
  expect(warnings).toEqual([expect.stringMatching(/^what this box is could not be written/u)]);
});

test('says it again when the relays have changed, and not for any other setting', async () => {
  const { say, relays, store, infos } = await world();
  say();
  store.append([setting]);
  await Promise.resolve();
  expect(infos()).toHaveLength(1);
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  await Promise.resolve();
  expect(infos().at(-1)).toMatchObject({ relays: ['http://127.0.0.1:10'] });
  expect(infos()).toHaveLength(2);
});

test('writes nothing once it is closed, also when a setting came just before', async () => {
  const { say, relays, store, infos } = await world();
  const { close } = say();
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  close();
  await Promise.resolve();
  store.append([setting]);
  await Promise.resolve();
  expect(infos()).toHaveLength(1);
});
