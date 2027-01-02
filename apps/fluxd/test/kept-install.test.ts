import { chmodSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from './install-script.ts';
import { version } from './install-world.ts';
import { type AtEnd, keptInstall } from './kept-install.ts';
import { textOf } from './text-of.ts';

// The tests of `fluxd remove` share one installation. What one of them does to it, the next one must not see.

let text = '';
beforeAll(async () => {
  text = await bundled('test/install-entry.ts', version);
});

// An installer that no other test here has, so that the first one it gives is really installed.
const installerOf = (name: string): string => `${text}\n// ${name}\n`;

// A test that ends when this one says so, and how.
const played = (): { atEnd: AtEnd; end: (state: string) => void } => {
  const ends: Parameters<AtEnd>[0][] = [];
  return {
    atEnd: (end) => {
      ends.push(end);
    },
    end: (state) => {
      for (const end of ends) end({ task: { result: { state } } });
    },
  };
};

test('the next test gets it as the installer left it, at the same place', async () => {
  const installer = installerOf('next');
  const { atEnd, end } = played();
  const { home, places, launchctl } = await keptInstall.forTest(installer, atEnd);
  const top = dirname(home);
  const all = textOf(top);
  expect(readdirSync(places.versions)).toContain(version);
  // What a test may do to it, and more.
  rmSync(places.versions, { recursive: true });
  chmodSync(home, 0o755);
  writeFileSync(join(home, 'one more'), 'x');
  writeFileSync(launchctl, 'another one');
  writeFileSync(join(top, 'loaded'), 'x');
  end('pass');
  expect((await keptInstall.forTest(installer)).home).toBe(home);
  expect(textOf(top)).toBe(all);
});

test('two at once are two', async () => {
  const installer = installerOf('two');
  const [one, other] = [await keptInstall.forTest(installer), await keptInstall.forTest(installer)];
  expect(one.home).not.toBe(other.home);
});

test('what a failed test had is given to nobody again', async () => {
  const installer = installerOf('failed');
  const { atEnd, end } = played();
  const { home } = await keptInstall.forTest(installer, atEnd);
  end('fail');
  expect((await keptInstall.forTest(installer)).home).not.toBe(home);
});
