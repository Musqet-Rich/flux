import { expect, test, vi } from 'vitest';

import { AttachedFiles } from './attached-files.ts';
import type { Prepared } from './prepare-file.ts';
import type { Uploads } from './uploads.ts';
import { whyNotYet } from './why-not-yet.ts';

const asItIs = (file: File): Promise<Prepared> => Promise.resolve({ name: file.name, blob: file });

const start = (prepare = asItIs) => {
  const uploads = { send: vi.fn<Uploads['send']>(), stop: vi.fn<Uploads['stop']>() };
  const attached = new AttachedFiles(uploads, prepare);
  const names = (place = 'one') =>
    attached
      .of(place)
      .now()
      .map(({ name }) => name);
  const ready = (place = 'one'): Promise<void> =>
    vi.waitFor(() => {
      expect(
        attached
          .of(place)
          .now()
          .every(({ state }) => state !== 'making'),
      ).toBe(true);
    });
  return { uploads, attached, names, ready };
};
const text = (name: string): File => new File([name], name, { type: 'text/plain' });

test('each session keeps its own, and they are sent under the name and size they have', async () => {
  const { attached, names, ready, uploads } = start();
  attached.add('one', [text('a.txt'), text('b.txt')]);
  attached.add('two', [text('c.txt')]);
  expect(whyNotYet(attached.of('one').now())).toBe('The files are being made ready.');
  await ready();
  expect([names(), names('two'), names('three')]).toEqual([['a.txt', 'b.txt'], ['c.txt'], []]);
  expect(whyNotYet(attached.of('one').now())).toBeUndefined();
  const files = attached.send('one');
  expect(files).toMatchObject([
    { name: 'a.txt', size: 5, mime: 'text/plain' },
    { name: 'b.txt', size: 5 },
  ]);
  expect(uploads.send.mock.calls[0]?.[0].map(({ id }) => id)).toEqual(files.map(({ id }) => id));
  // What is added meanwhile is for the next message.
  attached.add('one', [text('d.txt')]);
  attached.clear(
    'one',
    files.map(({ id }) => id),
  );
  expect(names()).toEqual(['d.txt']);
});

test('one that was taken away before it was ready stays away', async () => {
  const prepare = vi.fn<typeof asItIs>(asItIs);
  const { attached, names } = start(prepare);
  attached.add('one', [text('a.txt'), text('b.txt')]);
  const [, second] = attached.of('one').now();
  attached.remove('one', String(second?.id));
  await vi.waitFor(() => {
    expect(attached.of('one').now()[0]?.state).toBe('ready');
  });
  expect(names()).toEqual(['a.txt']);
  expect(prepare).toHaveBeenCalledTimes(1);
});

test('one that cannot be read holds the message up until it is out, and the next is made ready', async () => {
  const prepare = vi.fn<typeof asItIs>(asItIs).mockRejectedValueOnce(new DOMException('gone'));
  const { attached, ready } = start(prepare);
  attached.add('one', [text('bad'), text('good')]);
  await ready();
  const all = attached.of('one').now();
  expect(all.map(({ state }) => state)).toEqual(['unread', 'ready']);
  expect(whyNotYet(all)).toContain('cannot read “bad”');
  attached.remove('one', String(all[0]?.id));
  expect(whyNotYet(attached.of('one').now())).toBeUndefined();
});

test('those of a message that was not sent come back, and one can be sent again', async () => {
  const { attached, names, ready, uploads } = start();
  attached.add('one', [text('a.txt')]);
  await ready();
  const ids = attached.send('one').map(({ id }) => id);
  attached.clear('one', ids);
  attached.putBack('one', [...ids, 'unknown']);
  expect(names()).toEqual(['a.txt']);
  attached.sendAgain(String(ids[0]));
  attached.sendAgain('unknown');
  expect(uploads.send).toHaveBeenCalledTimes(2);
  expect(attached.own(String(ids[0]))?.size).toBe(5);
});

test('one of a message that was taken back goes no further once it is out', async () => {
  const { attached, ready, uploads } = start();
  attached.add('one', [text('a.txt')]);
  await ready();
  const ids = attached.send('one').map(({ id }) => id);
  attached.clear('one', ids);
  attached.putBack('one', ids);
  expect(uploads.stop).not.toHaveBeenCalled();
  attached.remove('one', String(ids[0]));
  expect(uploads.stop).toHaveBeenCalledWith(ids);
});

test('a file without a name and one with a very long name can be sent', async () => {
  const { attached, names, ready } = start((file) => Promise.reject(new Error(file.name)));
  attached.add('one', [text(''), text('x'.repeat(400))]);
  await ready();
  expect(names().map((name) => name.length)).toEqual([4, 300]);
});
