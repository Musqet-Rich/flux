import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, other } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from './connection.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const start = (): { seam: HandSeam; connection: Connection } => {
  const seam = new HandSeam();
  return { seam, connection: new Connection(seam, { version: '3.0.0' }) };
};

test('puts an answer in parts together, and asks each question by its own id', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const values = connection.ask('values.list', {});
  const list = connection.ask('sessions.list', {});
  const question = seam.line.last('values.list');
  seam.line.answer(question, { entries: ['a'], boxes: [{ box, awake: true }] }, true);
  seam.line.answer(seam.line.last('sessions.list'), { sessions: [] });
  seam.line.answer(question, { entries: ['b'], boxes: [] });
  await expect(list).resolves.toEqual({ sessions: [] });
  await expect(values).resolves.toEqual({
    entries: ['a', 'b'],
    boxes: [{ box, awake: true }],
  });
});

test('one that is refused, senseless or unanswered leaves the others alone', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const refused = connection.ask('search', { text: 'a' });
  seam.line.refuse(seam.line.last('search'), 'failed');
  const senseless = connection.ask('search', { text: 'b' });
  seam.line.answer(seam.line.last('search'), { hits: 'none' });
  const empty = connection.ask('search', { text: 'd' });
  seam.line.answer(seam.line.last('search'), null, true);
  seam.line.answer(seam.line.last('search'), { hits: [] });
  const silent = connection.ask('search', { text: 'c' });
  const fine = connection.ask('sessions.list', {});
  seam.line.answer(seam.line.last('sessions.list'), { sessions: [] });

  await expect(refused).rejects.toMatchObject({ name: 'AskError', code: 'failed' });
  await expect(senseless).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(empty).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(fine).resolves.toEqual({ sessions: [] });
  vi.advanceTimersByTime(15_000);
  await expect(silent).rejects.toMatchObject({ code: 'no_answer' });
});

test('a slow answer in parts is waited for as long as parts keep coming', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const list = connection.ask('sessions.list', {});
  const question = seam.line.last('sessions.list');
  for (let part = 0; part < 3; part += 1) {
    vi.advanceTimersByTime(14_000);
    seam.line.answer(question, { sessions: [] }, true);
  }
  vi.advanceTimersByTime(14_000);
  seam.line.answer(question, { sessions: [] });
  await expect(list).resolves.toEqual({ sessions: [] });
});

test('asks again on the next line, and forgets the parts of the last one', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const values = connection.ask('values.list', {});
  seam.line.answer(seam.line.last('values.list'), { entries: ['a'], boxes: [] }, true);
  const before = seam.line;
  before.events.closed();
  // Time without a line does not count against the box.
  vi.advanceTimersByTime(500);
  vi.advanceTimersByTime(60_000);
  expect(seam.lines).toHaveLength(2);
  seam.line.hello();
  // The old line has nothing more to say.
  before.answer(before.last('values.list'), { entries: ['late'], boxes: [] });
  seam.line.answer(seam.line.last('values.list'), { entries: ['a', 'b'], boxes: [] });
  await expect(values).resolves.toEqual({ entries: ['a', 'b'], boxes: [] });
});

test('a changed value is sent until it is answered, and a newer one comes back with its entry', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const change = { kind: 'setting', body: { name: 'send', value: 'queue' }, stamp: null } as const;
  const changed = connection.set(change);
  vi.advanceTimersByTime(15_000);
  expect(seam.line.asked('value.set')).toHaveLength(2);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  expect(seam.line.last('value.set').params).toEqual(change);
  const { id } = seam.line.last('value.set');
  const error = { code: 'newer', text: 'changed since', entry: '{"log":"x"}' };
  seam.line.events.frame({ type: 'res', id, ok: false, error });
  await expect(changed).rejects.toMatchObject({ code: 'newer', entry: '{"log":"x"}' });
});

test('asks another box by name', () => {
  const { seam, connection } = start();
  seam.line.hello();
  void connection.detail({ sort: 'tools', id: 't1' }, other);
  expect(seam.line.last('detail.get').to).toBe(other);
});

test('what no box could read is refused here, and not asked for ever', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  // Three bytes each, so this is over a megabyte, though not in letters.
  const text = '\u20AC'.repeat(400_000);
  const sent = connection.command('session.send', other, { message: { text }, mode: 'queue' });
  expect(sent.now()).toEqual({ state: 'refused', code: 'too_big' });
  await expect(connection.ask('search', { text })).rejects.toMatchObject({ code: 'too_big' });
  expect(seam.line.sent).toHaveLength(1);
});

test('a question that got no answer is not asked again on the next line', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const silent = connection.ask('search', { text: 'a' });
  vi.advanceTimersByTime(15_000);
  await expect(silent).rejects.toMatchObject({ code: 'no_answer' });
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  expect(seam.line.asked('search')).toHaveLength(0);
});

test('fetches a detail piece by piece, and goes on where it was after a break', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const detail = connection.detail({ sort: 'text', id: 'long' });
  // Two bytes, then four. The letters of base64url are not all those of base64.
  seam.line.answer(seam.line.last('detail.get'), { data: '-_8', size: 6 });
  await vi.advanceTimersByTimeAsync(0);
  expect(seam.line.last('detail.get').params).toEqual({ sort: 'text', id: 'long', from: 2 });
  seam.line.events.closed();
  await vi.advanceTimersByTimeAsync(500);
  seam.line.hello();
  expect(seam.line.last('detail.get').params).toMatchObject({ from: 2 });
  seam.line.answer(seam.line.last('detail.get'), { data: 'AQIDBA', size: 6 });
  await expect(detail).resolves.toEqual(new Uint8Array([251, 255, 1, 2, 3, 4]));
});

test.each([
  ['in parts', { data: 'AQID', size: 6 }, true],
  ['that stops before its end', { data: '', size: 6 }, false],
  ['that is larger than it says', { data: 'AQID', size: 2 }, false],
])('takes no detail %s', async (_, piece, more) => {
  const { seam, connection } = start();
  seam.line.hello();
  const detail = connection.detail({ sort: 'text', id: 'long' });
  const question = seam.line.last('detail.get');
  seam.line.answer(question, piece, more);
  seam.line.answer(question, piece);
  await expect(detail).rejects.toMatchObject({ code: 'bad_answer' });
});
