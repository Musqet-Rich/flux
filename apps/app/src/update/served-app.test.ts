import { expect, test } from 'vitest';

import { servedApp } from './served-app.ts';

type Page = Parameters<typeof servedApp>[0];

interface World {
  page: Page;
  asked: unknown[];
  kept: Map<string, string>;
  loads: () => number;
  // The page goes.
  leave: () => void;
  // The page is there: `persisted` if somebody came back to it as it was.
  show: (persisted: boolean) => void;
}

const world = (answer: () => Promise<Response>, fails = false): World => {
  const kept = new Map<string, string>();
  const asked: unknown[] = [];
  const heard = new Map<string, (event: { persisted: boolean }) => void>();
  let loads = 0;
  const reach = (): Map<string, string> => {
    if (fails) throw new DOMException('it keeps nothing', 'SecurityError');
    return kept;
  };
  const page = {
    fetch: async (...all: unknown[]) => {
      asked.push(all);
      return answer();
    },
    sessionStorage: {
      getItem: (name: string) => reach().get(name) ?? null,
      setItem: (name: string, text: string) => {
        reach().set(name, text);
      },
      removeItem: (name: string) => {
        reach().delete(name);
      },
    },
    location: {
      reload: () => {
        loads += 1;
      },
    },
    addEventListener: (type: string, hears: (event: { persisted: boolean }) => void) => {
      heard.set(type, hears);
    },
  };
  return {
    page: page as unknown as Page,
    asked,
    kept,
    loads: () => loads,
    leave: () => {
      heard.get('pagehide')?.({ persisted: true });
    },
    show: (persisted) => {
      heard.get('pageshow')?.({ persisted });
    },
  };
};
const says =
  (body: string, status = 200) =>
  (): Promise<Response> =>
    Promise.resolve(new Response(body, { status }));

test('the relay says which version it serves, asked past every cache', async () => {
  const { page, asked } = world(says('{"ok":true,"protocol":3,"version":"3.1.0","commit":null}'));
  expect(await servedApp(page).version()).toBe('3.1.0');
  expect(asked).toEqual([['/healthz', { cache: 'no-store' }]]);
});

test.each([
  says('<!doctype html>'),
  says('null'),
  says('{"version":3}'),
  says('{"version":"3.1.0"}', 503),
  () => Promise.reject(new TypeError('no network')),
])('what cannot be known is nothing', async (answer) => {
  expect(await servedApp(world(answer).page).version()).toBeUndefined();
});

test('what is written is kept as the page goes, not before, and is there once', () => {
  const { page, kept, leave } = world(says('{}'));
  const app = servedApp(page);
  let text = 'half';
  app.handOn(() => 'of another one');
  app.handOn(() => text);
  expect(kept.size).toBe(0);
  // The browser asked, and somebody stayed and wrote on.
  text = 'whole';
  leave();
  const next = servedApp(page);
  expect(next.written()).toBe('whole');
  expect(next.written()).toBeUndefined();
  expect(kept.size).toBe(0);
});

test('with nothing written any more, nothing is left of what was kept before', () => {
  const { page, kept, leave } = world(says('{}'));
  const app = servedApp(page);
  let text: string | undefined = 'half';
  app.handOn(() => text);
  leave();
  expect(kept.size).toBe(1);
  // Somebody came back to this very page, and sent it.
  text = undefined;
  leave();
  expect(kept.size).toBe(0);
});

test('once somebody is back on the page as it was, nothing is kept any more', () => {
  const { page, kept, leave, show } = world(says('{}'));
  servedApp(page).handOn(() => 'half');
  leave();
  show(false);
  expect(kept.size).toBe(1);
  show(true);
  expect(kept.size).toBe(0);
});

test('an older text does not stay where there is no room for the new one', () => {
  const { page, kept, leave } = world(says('{}'));
  servedApp(page).handOn(() => 'longer than the other');
  kept.set('flux.written', 'sent since');
  page.sessionStorage.setItem = () => {
    throw new DOMException('no room', 'QuotaExceededError');
  };
  leave();
  expect(kept.size).toBe(0);
});

test('a browser that keeps nothing loads it all the same', () => {
  const { page, loads, leave } = world(says('{}'), true);
  const app = servedApp(page);
  app.handOn(() => 'half');
  app.load();
  leave();
  expect(loads()).toBe(1);
  expect(app.written()).toBeUndefined();
});

test('whether it would be kept is tried, and nothing is left of that', () => {
  const { page, kept } = world(says('{}'));
  expect(servedApp(page).keeps('half')).toBe(true);
  expect(kept.size).toBe(0);
  expect(servedApp(world(says('{}'), true).page).keeps('half')).toBe(false);
});
