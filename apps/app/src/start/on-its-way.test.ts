// @vitest-environment happy-dom
import { expect, test, vi } from 'vitest';

import { drawPage } from '../../test/DrawPage.tsx';
import { askBeforeLeaving } from '../files/ask-before-leaving.ts';
import { onItsWay } from './on-its-way.ts';

const isAsked = (): boolean =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

test('a setting that no box has yet holds the page, and one that is saved does not', async () => {
  const { parts, seam } = drawPage([]);
  askBeforeLeaving(window, onItsWay(parts));
  seam.line.events.closed();
  expect(isAsked()).toBe(false);
  parts.changes.change('settle-after', 'off');
  expect(isAsked()).toBe(true);
  parts.connection.tryNow();
  seam.line.hello();
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await vi.waitFor(() => {
    expect(isAsked()).toBe(false);
  });
});

test('one that is refused does not hold it, nor does one of two that is saved let it go', async () => {
  const { parts, seam } = drawPage([]);
  askBeforeLeaving(window, onItsWay(parts));
  parts.answers.give('box/x/account', 'work', { seen: null, asked: 'one' });
  const first = seam.line.last('value.set');
  expect(isAsked()).toBe(true);
  parts.changes.change('settle-after', 'off');
  seam.line.refuse(first, 'newer');
  await vi.waitFor(() => {
    expect(parts.answers.standing.now().get('box/x/account')?.is).toBe('failed');
  });
  expect(isAsked()).toBe(true);
  seam.line.refuse(seam.line.last('value.set'), 'newer');
  await vi.waitFor(() => {
    expect(isAsked()).toBe(false);
  });
});

test('a message that no box has yet holds the page, as the next page knows nothing of it', () => {
  const { parts, seam } = drawPage([]);
  askBeforeLeaving(window, onItsWay(parts));
  seam.line.events.closed();
  parts.connection.command('session.send', 'one', { message: { text: 'Go on' }, mode: 'queue' });
  expect(drawPage([]).seam.line.asked('command.send')).toEqual([]);
  expect(isAsked()).toBe(true);
  parts.connection.tryNow();
  seam.line.hello();
  const sent = seam.line.last('command.send');
  expect(sent.params).toMatchObject({ args: { message: { text: 'Go on' } } });
  seam.line.answer(sent, {});
  expect(isAsked()).toBe(false);
});

test('a download holds the page until it is over, as it ends with the page', () => {
  const { parts } = drawPage([]);
  askBeforeLeaving(window, onItsWay(parts));
  expect(isAsked()).toBe(false);
  const film = { box: 'box-1', path: 'film.mov', name: 'film.mov' };
  parts.downloads.start(film);
  expect(isAsked()).toBe(true);
  parts.downloads.stop(film);
  expect(isAsked()).toBe(false);
});
