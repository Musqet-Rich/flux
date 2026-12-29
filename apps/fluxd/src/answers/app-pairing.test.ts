import { pairingLink } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { appsThatPair, relays, secretOf } from '../../test/pairing-app.ts';

test('an app gets a link to this box, and until when it is good', async () => {
  const { app, box } = await appsThatPair();
  const from = performance.timeOrigin + performance.now();
  const { link, until } = app().open();
  expect(pairingLink.read(link)).toEqual({
    relay: relays[0],
    key: box.pair.publicKey,
    secret: secretOf(link),
  });
  // Ten minutes, however slow this machine is.
  expect(until).toBeGreaterThan(from + 599_000);
  expect(until).toBeLessThan(from + 660_000);
});

test('it is asked with the digits of the new screen, says yes, and hears who joined', async () => {
  const { app, asked, box, joined } = await appsThatPair();
  const [one, other] = [app(), app()];
  const { pairing, question, digits } = await asked(one);
  expect(question).toMatchObject({ digits, name: 'Phone', type: 'app' });
  expect(question.warning).toBeUndefined();
  expect(box.members.standing(question.member)).toBe('stranger');
  expect(one.parts('pairing.answer', { pairing, question: question.id, same: true })).toEqual([{}]);
  const news = await one.news(2);
  expect(news.slice(1)).toEqual([{ pairing, state: 'joined', member: question.member }]);
  expect(box.members.standing(question.member)).toBe('served');
  expect(joined.map(({ id }) => id)).toEqual([question.member]);
  expect(other.live('pairing')).toEqual([]);
});

test('a phone that comes by a link for a box is told of first', async () => {
  const { app, asked } = await appsThatPair();
  const { question } = await asked(app(), 'full');
  expect(question).toMatchObject({ type: 'full', warning: 'says_app' });
});

test('digits that differ let nobody in', async () => {
  const { app, asked, box } = await appsThatPair();
  const one = app();
  const { pairing, question, phone } = await asked(one);
  expect(one.parts('pairing.answer', { pairing, question: question.id, same: false })).toEqual([
    {},
  ]);
  expect((await one.news(2)).slice(1)).toEqual([{ pairing, state: 'ended', why: 'refused' }]);
  expect(phone.isClosed()).toBe(true);
  expect(box.members.standing(question.member)).toBe('stranger');
});

test('a question is answered once, and only by its own id', async () => {
  const { app, asked, joined } = await appsThatPair();
  const one = app();
  const { pairing, question } = await asked(one);
  const refused = (id: string, same: boolean): string =>
    one.refusal('pairing.answer', { pairing, question: id, same });
  expect(refused(crypto.randomUUID(), true)).toBe('not_found');
  one.parts('pairing.answer', { pairing, question: question.id, same: true });
  expect(refused(question.id, false)).toBe('not_found');
  await one.news(2);
  expect(refused(question.id, true)).toBe('not_found');
  expect(joined).toHaveLength(1);
});

test('a newcomer that leaves is not asked about any more', async () => {
  const { app, asked, box } = await appsThatPair();
  const one = app();
  const { pairing, question, phone } = await asked(one);
  phone.at.gone();
  expect(one.live('pairing').at(-1)).toEqual({ pairing, state: 'ended', why: 'newcomer_left' });
  const answer = { pairing, question: question.id, same: true };
  expect(one.refusal('pairing.answer', answer)).toBe('not_found');
  expect(box.members.standing(question.member)).toBe('stranger');
});

test('a question of this pairing is not answered under the name of the last one', async () => {
  const { app, asked, box } = await appsThatPair();
  const one = app();
  const { pairing: old } = one.open();
  one.parts('pairing.cancel', { pairing: old });
  const { question } = await asked(one);
  const answer = { pairing: old, question: question.id, same: true };
  expect(one.refusal('pairing.answer', answer)).toBe('not_found');
  expect(box.members.standing(question.member)).toBe('stranger');
  one.gone();
});

test('another app can neither answer nor cancel it, nor open a second one', async () => {
  const { app, asked, box } = await appsThatPair();
  const [one, other] = [app(), app()];
  const { pairing, question } = await asked(one);
  const answer = { pairing, question: question.id, same: true };
  expect(other.refusal('pairing.answer', answer)).toBe('not_found');
  expect(other.refusal('pairing.cancel', { pairing })).toBe('not_found');
  expect(other.refusal('pairing.open', { type: 'app' })).toBe('already_open');
  expect(one.refusal('pairing.open', { type: 'app' })).toBe('already_open');
  other.gone();
  expect(box.members.standing(question.member)).toBe('stranger');
  // It is still open, and still asked.
  one.parts('pairing.answer', answer);
  expect(await one.news(2)).toMatchObject([{ state: 'asks' }, { state: 'joined' }]);
});

test('one that is open at the terminal keeps an app from opening another', async () => {
  const { app, open } = await appsThatPair();
  const { pairing } = open();
  const one = app();
  expect(one.refusal('pairing.open', { type: 'app' })).toBe('already_open');
  one.gone();
  expect(pairing.isOver).toBe(false);
  pairing.cancel();
});

test('it cancels, which is fine twice, and can open the next', async () => {
  const { app } = await appsThatPair();
  const one = app();
  const first = one.open();
  expect(one.parts('pairing.cancel', { pairing: first.pairing })).toEqual([{}]);
  const ended = [{ pairing: first.pairing, state: 'ended', why: 'cancelled' }];
  expect(one.live('pairing')).toEqual(ended);
  expect(one.parts('pairing.cancel', { pairing: first.pairing })).toEqual([{}]);
  expect(one.live('pairing')).toEqual(ended);
  const second = one.open();
  expect(secretOf(second.link)).not.toBe(secretOf(first.link));
  expect(one.refusal('pairing.cancel', { pairing: first.pairing })).toBe('not_found');
  one.gone();
});

test('after a yes it is too late to cancel', async () => {
  const { app, asked } = await appsThatPair();
  const one = app();
  const { pairing, question } = await asked(one);
  one.parts('pairing.answer', { pairing, question: question.id, same: true });
  expect(one.parts('pairing.cancel', { pairing })).toEqual([{}]);
  expect(await one.news(2)).toMatchObject([{ state: 'asks' }, { state: 'joined' }]);
});

test('its pairing ends with its line, and nothing more is sent there', async () => {
  const { app, asked } = await appsThatPair();
  const one = app();
  const { phone } = await asked(one);
  one.gone();
  expect(phone.isClosed()).toBe(true);
  expect(one.live('pairing')).toHaveLength(1);
  app().open();
});

test('an app that has left opens nothing by a question that still waited', async () => {
  const { app } = await appsThatPair();
  const one = app({ isHeld: true });
  one.request('sessions.list', {});
  one.request('pairing.open', { type: 'full' });
  one.gone();
  // As if whoever holds the line had gone on after its end.
  one.left();
  expect(one.frames.at(-1)).toMatchObject({ type: 'res', ok: false, error: { code: 'failed' } });
  app().open();
});

test('after a yes the new member gets in, though the line of the app ends', async () => {
  const { app, asked, box, events } = await appsThatPair();
  const one = app();
  const { pairing, question } = await asked(one);
  one.parts('pairing.answer', { pairing, question: question.id, same: true });
  one.gone();
  await vi.waitFor(() => {
    expect(events).toContain('joined');
  });
  expect(box.members.standing(question.member)).toBe('served');
  expect(one.live('pairing')).toHaveLength(1);
});

test('a limited box adds nobody, and a box that asks is not an app', async () => {
  const { app, box } = await appsThatPair();
  expect(app({ type: 'full' }).refusal('pairing.open', { type: 'app' })).toBe('unsupported');
  vi.spyOn(box.members, 'isFull').mockReturnValue(false);
  expect(app().refusal('pairing.open', { type: 'app' })).toBe('not_a_full_box');
});

test('while the box stops, it is only refused', async () => {
  const { app, desk, warnings } = await appsThatPair();
  desk.close();
  expect(app().refusal('pairing.open', { type: 'app' })).toBe('failed');
  expect(warnings).toEqual([]);
});

test('what goes wrong with a yes is one sentence, with nothing of the pairing in it', async () => {
  const { app, asked, box, warnings } = await appsThatPair();
  const one = app();
  const { pairing, question } = await asked(one);
  const add = vi.spyOn(box.members, 'add');
  add.mockRejectedValueOnce(new TypeError(`${question.digits} ${question.member}`));
  one.parts('pairing.answer', { pairing, question: question.id, same: true });
  expect((await one.news(2)).at(-1)).toEqual({ pairing, state: 'ended', why: 'not_stored' });
  await vi.waitFor(() => {
    expect(warnings).toEqual([
      'a new member could not be let in, as something went wrong. Try it again.',
    ]);
  });
});
