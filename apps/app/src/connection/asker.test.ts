import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, other, session } from '../../test/hand-line.ts';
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

// Something that was found.
const hit = (text: string): object => ({ session, place: { log: `${box}.run1`, seq: 1 }, text });

test('puts an answer in parts together, and asks each question by its own id', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const long = connection.ask('search', { text: 'a' });
  const question = seam.line.last('search');
  const short = connection.ask('search', { text: 'x' });
  seam.line.answer(question, { hits: [hit('one')] }, true);
  seam.line.answer(seam.line.last('search'), { hits: [] });
  seam.line.answer(question, { hits: [hit('two')] });
  await expect(short).resolves.toEqual({ hits: [] });
  await expect(long).resolves.toEqual({ hits: [hit('one'), hit('two')] });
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
  const fine = connection.ask('search', { text: 'x' });
  seam.line.answer(seam.line.last('search'), { hits: [] });

  await expect(refused).rejects.toMatchObject({ name: 'AskError', code: 'failed' });
  await expect(senseless).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(empty).rejects.toMatchObject({ code: 'bad_answer' });
  await expect(fine).resolves.toEqual({ hits: [] });
  vi.advanceTimersByTime(15_000);
  await expect(silent).rejects.toMatchObject({ code: 'no_answer' });
});

test('a box may take longer to look who is signed in, but not for ever', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const looked = connection.ask('account.look', {});
  const asked = seam.line.last('account.look');
  const silent = connection.ask('account.look', {});
  vi.advanceTimersByTime(70_000);
  seam.line.answer(asked, { at: 1000 });
  await expect(looked).resolves.toEqual({ at: 1000 });
  vi.advanceTimersByTime(5000);
  await expect(silent).rejects.toMatchObject({ code: 'no_answer' });
});

test('a slow answer in parts is waited for as long as parts keep coming', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const list = connection.ask('search', { text: 'x' });
  const question = seam.line.last('search');
  for (let part = 0; part < 3; part += 1) {
    vi.advanceTimersByTime(14_000);
    seam.line.answer(question, { hits: [] }, true);
  }
  vi.advanceTimersByTime(14_000);
  seam.line.answer(question, { hits: [] });
  await expect(list).resolves.toEqual({ hits: [] });
});

test('asks again on the next line, and forgets the parts of the last one', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const found = connection.ask('search', { text: 'x' });
  seam.line.answer(seam.line.last('search'), { hits: [hit('one')] }, true);
  const before = seam.line;
  before.events.closed();
  // Time without a line does not count against the box.
  vi.advanceTimersByTime(500);
  vi.advanceTimersByTime(60_000);
  expect(seam.lines).toHaveLength(2);
  seam.line.hello();
  // The old line has nothing more to say.
  before.answer(before.last('search'), { hits: [hit('late')] });
  seam.line.answer(seam.line.last('search'), { hits: [hit('one'), hit('two')] });
  await expect(found).resolves.toEqual({ hits: [hit('one'), hit('two')] });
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

test('a value that needs a feature is not sent again to a box that lacks it', async () => {
  const { seam, connection } = start();
  seam.line.hello({ features: ['rename'] });
  const change = { kind: 'setting', body: { name: 'send', value: 'queue' }, stamp: null } as const;
  const changed = connection.set(change, 'rename');
  const without = connection.set(change);
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  await expect(changed).rejects.toMatchObject({ code: 'no_answer' });
  expect(seam.line.asked('value.set')).toHaveLength(1);
  vi.advanceTimersByTime(15_000);
  expect(seam.line.asked('value.set')).toHaveLength(2);
  seam.line.answer(seam.line.last('value.set'), { stamp: 3 });
  await expect(without).resolves.toEqual({ stamp: 3 });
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
  expect(seam.line.sent.filter(({ type }) => type === 'req')).toMatchObject([
    { method: 'sessions.list' },
    { method: 'values.list' },
  ]);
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
  ['that cannot be decoded', { data: 'A', size: 6 }, false],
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

// Answers the newest question for a piece with one of three bytes, and says where it began.
const piece = async (seam: HandSeam, data: string, size: number): Promise<unknown> => {
  const question = seam.line.last('detail.get');
  seam.line.answer(question, { data, size });
  await vi.advanceTimersByTimeAsync(0);
  return question.params;
};

test('starts a detail again if its size changes on the way', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const detail = connection.detail({ sort: 'text', id: 'long' });
  await piece(seam, 'AQID', 6);
  expect(await piece(seam, 'BAUG', 7)).toMatchObject({ from: 3 });
  expect(await piece(seam, 'AQID', 6)).toMatchObject({ from: 0 });
  expect(await piece(seam, 'BAUG', 6)).toMatchObject({ from: 3 });
  await expect(detail).resolves.toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]));
});

test('gives a detail up that changes for the fourth time', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const gaveUp = vi.fn<(error: unknown) => void>();
  connection.detail({ sort: 'text', id: 'long' }).catch(gaveUp);
  // From 0 and then a changed one, each time.
  await piece(seam, 'AQID', 6);
  await piece(seam, 'BAUG', 7);
  await piece(seam, 'AQID', 6);
  await piece(seam, 'BAUG', 7);
  await piece(seam, 'AQID', 6);
  await piece(seam, 'BAUG', 7);
  await piece(seam, 'AQID', 6);
  expect(gaveUp).not.toHaveBeenCalled();
  await piece(seam, 'BAUG', 7);
  expect(gaveUp.mock.calls).toMatchObject([[{ code: 'bad_answer' }]]);
});

test('a detail that is gone part-way fails as a whole', async () => {
  const { seam, connection } = start();
  seam.line.hello();
  const detail = connection.detail({ sort: 'text', id: 'long' });
  seam.line.answer(seam.line.last('detail.get'), { data: 'AQID', size: 6 });
  await vi.advanceTimersByTimeAsync(0);
  seam.line.refuse(seam.line.last('detail.get'), 'not_found');
  await expect(detail).rejects.toMatchObject({ code: 'not_found' });
});

test('what belongs to one line is never asked on the next, nor without one', async () => {
  const { seam, connection } = start();
  await expect(connection.askOnce('pairing.open', { type: 'app' })).rejects.toMatchObject({
    code: 'away',
  });
  seam.line.hello();
  expect(seam.line.asked('pairing.open')).toEqual([]);
  const open = connection.askOnce('pairing.open', { type: 'app' });
  seam.line.events.closed();
  await expect(open).rejects.toMatchObject({ code: 'away' });
  connection.tryNow();
  seam.line.hello();
  expect(seam.lines).toHaveLength(2);
  expect(seam.line.asked('pairing.open')).toEqual([]);
});
