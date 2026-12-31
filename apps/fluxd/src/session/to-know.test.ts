import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { letKnow } from '../../test/let-know.ts';
import { givenTo } from '../../test/order-world.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { sessionRows } from '../answers/session-rows.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const day = 24 * 60 * 60_000;
const steps = byText({ go: [say('I begin.'), { do: 'wait', until: never }] });

const rest = async (
  now?: () => number,
): Promise<{ box: RunningBox; session: string; to: { to: string } }> => {
  const box = await runningBox(scriptedAgent(steps), now && { now });
  const { session } = box.open('one');
  await box.turns(session, 1);
  return { box, session, to: { to: session } };
};

const removed = (box: RunningBox, session: string): string[] =>
  box.bodies('queue', session).flatMap(({ id, status }) => (status === 'removed' ? [id] : []));

test('it changes nothing but the list of what is to be known', async () => {
  const { box, session } = await rest();
  const [before] = sessionRows(box.store, session);
  const id = letKnow(box, session, 'Note.');
  expect(sessionRows(box.store, session)).toEqual([before]);
  expect(before?.queued).toBe(0);
  expect(box.queue(session)).toEqual([]);
  expect(box.store.toKnow(session)).toMatchObject([{ body: { id, status: 'waiting' } }]);
});

test('nothing starts for it, also in a fluxd that begins with it', async () => {
  const { box, session } = await rest();
  letKnow(box, session, 'Note.');
  await box.sessions.close();
  const again = await runningBox(scriptedAgent(steps), { in: box.folder });
  again.sessions.look();
  again.send(session, 'two');
  await again.turns(session, 2);
  expect(again.bodies('turn.ended', session)).toHaveLength(2);
  expect(givenTo(again, session)).toEqual(['one', 'Note.', 'two']);
});

test('a stop does not hold it, and it lets go of nothing that is held', async () => {
  const { box, session, to } = await rest();
  box.send(session, 'go');
  const turn = await box.running(session);
  const waits = box.send(session, 'waits');
  const early = letKnow(box, session, 'Early.');
  box.command('session.stop', { turn }, to);
  await box.turns(session, 2);
  const late = letKnow(box, session, 'Late.');
  expect(box.queue(session)).toMatchObject([{ id: waits, status: 'held' }]);
  expect(box.store.toKnow(session)).toMatchObject([
    { body: { id: early, status: 'waiting' } },
    { body: { id: late, status: 'waiting' } },
  ]);
  box.send(session, 'on', 'steer');
  await box.turns(session, 4);
  expect(givenTo(box, session)).toEqual(['one', 'go', 'Early.', 'Late.', 'on', 'waits']);
});

test('the context can be cleared, and it is kept', async () => {
  const { box, session, to } = await rest();
  letKnow(box, session, 'Note.');
  expect(box.result(box.command('session.clear', {}, to))?.state).toBe('done');
  expect(box.store.toKnow(session)).toHaveLength(1);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(givenTo(box, session)).toEqual(['one', 'Note.', 'two']);
});

test('the newest 20 are kept', async () => {
  const { box, session } = await rest();
  const ids = Array.from({ length: 22 }, (_, at) => letKnow(box, session, String(at)));
  expect(removed(box, session)).toEqual(ids.slice(0, 2));
  expect(box.store.toKnow(session).map(({ body }) => body.id)).toEqual(ids.slice(2));
});

test('one is good for 24 hours from when it was sent, also if it was edited since', async () => {
  let time = 1000;
  const { box, session, to } = await rest(() => time);
  const old = letKnow(box, session, 'Old.');
  time += 1;
  letKnow(box, session, 'In time.');
  time += day - 1;
  box.command('queue.edit', { message: old, edited: { text: 'Better.' } }, to);
  time += 1;
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(givenTo(box, session)).toEqual(['one', 'In time.', 'two']);
  expect(removed(box, session)).toEqual([old]);
});

test('it can be edited and removed, and is never sent now or as a steer', async () => {
  const { box, session, to } = await rest();
  const [one, two] = [letKnow(box, session, 'One.'), letKnow(box, session, 'Two.')];
  box.command('queue.edit', { message: one, edited: { text: 'Better.' } }, to);
  box.command('queue.remove', { message: two }, to);
  const steer = { message: { text: 'x' }, mode: 'steer', onlyToKnow: true } as const;
  const refused = [
    box.command('queue.now', { message: one }, to),
    box.command('session.send', steer, to),
  ];
  expect(refused.map((id) => box.result(id))).toMatchObject([
    { state: 'refused', code: 'only_to_know' },
    { state: 'refused', code: 'only_to_know' },
  ]);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(givenTo(box, session)).toEqual(['one', 'Better.', 'two']);
});

test('one whose file is not here waits for it, and keeps nothing else back', async () => {
  const { box, session } = await rest();
  const file = { id: 'f'.repeat(64), name: 'a.txt', size: 3 };
  letKnow(box, session, 'With a file.', { attachments: [file] });
  letKnow(box, session, 'Without.');
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(givenTo(box, session)).toEqual(['one', 'Without.', 'two']);
  expect(box.store.toKnow(session)).toHaveLength(1);
});

test('an agent that lost its history gets it once, in front of the chat and not in it', async () => {
  const { box, session } = await rest();
  letKnow(box, session, 'Note.');
  await box.sessions.close();
  const texts: string[] = [];
  const other = scriptedAgent((messages) => {
    texts.push(...messages.map(({ text }) => text));
    return [];
  });
  const again = await runningBox(other, { in: box.folder });
  again.send(session, 'two');
  await again.turns(session, 2);
  expect(texts).toHaveLength(1);
  expect(texts[0]).toMatch(/^\[From the operator, only for you to know\]\n\nNote\.\n\n/u);
  expect(texts[0]).toContain('The operator:\n> one');
  expect(texts[0]?.match(/Note\./gu)).toHaveLength(1);
});
