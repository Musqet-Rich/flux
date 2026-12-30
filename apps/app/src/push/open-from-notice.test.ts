import { expect, test, vi } from 'vitest';

import { idOf } from '../../test/made-row.ts';
import { openFromNotice } from './open-from-notice.ts';

const page = (): { hash: () => string; hear: (data: unknown) => void; started: () => number } => {
  const worker = Object.assign(new EventTarget(), { startMessages: vi.fn<() => void>() });
  const location = { hash: '#/' };
  openFromNotice({ navigator: { serviceWorker: worker }, location } as unknown as Window);
  return {
    hash: () => location.hash,
    hear: (data) => {
      worker.dispatchEvent(new MessageEvent('message', { data }));
    },
    started: () => worker.startMessages.mock.calls.length,
  };
};

test('a tapped notification opens its session, also one tapped while the page was loading', () => {
  const { hash, hear, started } = page();
  expect(started()).toBe(1);
  hear({ type: 'flux.open', session: idOf('one') });
  expect(hash()).toBe(`#/session/${idOf('one')}`);
});

test.each([
  ['nothing', null],
  ['text', 'flux.open'],
  ['another message', { type: 'else', session: idOf('one') }],
  ['no session', { type: 'flux.open' }],
  ['what is no name of a session', { type: 'flux.open', session: '../settings' }],
])('%s opens nothing', (_what, data) => {
  const { hash, hear } = page();
  hear(data);
  expect(hash()).toBe('#/');
});

test('a browser without service workers is left alone', () => {
  const location = { hash: '#/' };
  expect(() => {
    openFromNotice({ navigator: {}, location } as unknown as Window);
  }).not.toThrow();
});
