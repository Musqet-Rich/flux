// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { fileIconIn } from '../../test/file-icon-in.ts';
import { box, made } from '../../test/hand-line.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';

afterEach(() => {
  vi.restoreAllMocks();
});

const file = { id: 'f1', turn: 't1', name: 'film.mov', size: 6, note: 'The film' };
const given = { ...file, path: 'july/film.mov', version: 'v1' };

const start = (body: object = given) => {
  const one = openChat({}, [['msg.file', body]]);
  const line = (): string => one.page.querySelector('.sent-file')?.textContent ?? '';
  const says = async (does: () => void): Promise<void> => {
    one.box(does);
    // The browser takes a few turns to put a file away.
    await vi.waitFor(async () => {
      await one.settled();
      expect(line()).not.toContain('Downloading.');
    });
  };
  return { ...one, line, says };
};
const answer = ({ seam }: OpenPage, text: string, more = {}): void => {
  const said = { data: btoa(text), size: 6, version: 'v1', ...more };
  seam.line.answer(seam.line.last('files.read'), said);
};
const saves = () => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
};

test('a tap downloads a file from the shared folder of its box, and opens nothing', async () => {
  const click = saves();
  const one = start();
  expect(one.line()).toBe('A file for you: film.mov 6 bytes The film Download');
  expect(fileIconIn(one.page.querySelector('.sent-file'))).toBe('video');
  one.click(one.line());
  await one.settled();
  const { params, to } = one.seam.line.last('files.read');
  expect([params, to]).toEqual([{ box, path: given.path, from: 0 }, box]);
  expect(one.parts.navigation.now().isDetails).toBeUndefined();
  one.box(() => {
    answer(one, 'one');
  });
  await vi.waitFor(async () => {
    await one.settled();
    expect(one.line()).toContain('50% of 6 bytes');
  });
  expect(one.page.querySelector('progress')).toMatchObject({ value: 3, max: 6 });
  await one.says(() => {
    answer(one, 'two');
  });
  expect(one.line()).toContain('Downloaded.');
  expect(one.line()).not.toContain('It was changed');
  expect(click.mock.contexts).toMatchObject([{ download: 'film.mov' }]);
});

test('Cancel stops it, and the line can be tapped again', async () => {
  const one = start();
  one.click(one.line());
  await one.settled();
  one.click('Cancel film.mov');
  expect(one.line()).toContain('Download');
  expect(one.page.querySelector('progress')).toBeNull();
  expect(document.activeElement?.textContent).toContain('film.mov');
});

test('one that was changed since is given as it is now, and says so', async () => {
  saves();
  const one = start();
  one.click(one.line());
  await one.settled();
  await one.says(() => {
    answer(one, 'onetwo', { version: 'v2' });
  });
  expect(one.line()).toContain('It was changed since it was given to you.');
});

test('one that is gone says so, whether its box knows it or it is from before', async () => {
  const one = start();
  one.click(one.line());
  await one.settled();
  await one.says(() => {
    one.seam.line.refuse(one.seam.line.last('files.read'), 'not_found');
  });
  expect(one.line()).toContain('This file is no longer there.');

  const old = start(file);
  expect(old.line()).toContain('This file is no longer there.');
  expect(old.page.querySelector('.sent-file button')).toBeNull();
});

test('without a line it says that it waits for one', async () => {
  const one = start();
  one.click(one.line());
  await one.settled();
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(one.line()).toContain('There is no connection. It goes on once there is one.');
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.entries(made({ seq: 200 }));
  });
  expect(one.seam.line.asked('files.read')).toHaveLength(1);
});

test('the same path given again with something else in it is not said to be downloaded', async () => {
  saves();
  const one = start();
  one.click(one.line());
  await one.settled();
  await one.says(() => {
    answer(one, 'onetwo');
  });
  expect(one.line()).toContain('Downloaded.');
  one.box(() => {
    const body = { ...given, id: 'f2', version: 'v2' };
    one.seam.line.entries(made({ seq: 200, kind: 'msg.file', body }));
  });
  const [, second] = one.page.querySelectorAll('.sent-file');
  expect(second?.textContent).toBe('A file for you: film.mov 6 bytes The film Download');
});
