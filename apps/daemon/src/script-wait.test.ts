import { expect, test } from 'vitest';

import { sessionWaitRig } from '../test/session-wait-rig.ts';
import { scriptWait } from './script-wait.ts';

// `flux send --wait` (script-wait.ts): the daemon's session wait on the target, then what the turns
// after the send logged, over the real stores and waits registry.

const { setup, notify, settle } = sessionWaitRig;

type Rig = ReturnType<typeof setup>;

const say = (rig: Rig, text: string): void => {
  rig.emit(rig.log.append('kid', { type: 'msg.assistant', payload: { text } }));
};

const ended = (rig: Rig, error?: true): void => {
  const payload = error === undefined ? {} : { error };
  rig.emit(rig.log.append('kid', { type: 'turn.ended', payload }));
};

// A wait from the send's seq (the log's last, as the script's write was just logged).
const waitFrom = (rig: Rig, timeoutMs?: number) => {
  const after = rig.log.lastSeq('kid');
  const timeout = timeoutMs === undefined ? {} : { timeoutMs };
  return scriptWait.wait(rig.options, { type: 'script.wait', target: 'kid', after, ...timeout });
};

test('waits for the turn to end, then gives its last reply and report', async () => {
  const rig = setup();
  say(rig, 'an older reply, before the send');
  const answer = waitFrom(rig);
  say(rig, 'looking');
  say(rig, 'done: the disk is cleared');
  await notify(rig, 'done', 'status: cleared / needs: none / next: nothing');
  ended(rig);
  await settle();
  rig.state('kid', 'idle');
  expect(await answer).toEqual({
    outcome: 'met',
    state: 'idle',
    reply: 'done: the disk is cleared',
    report: { level: 'done', summary: 'status: cleared / needs: none / next: nothing' },
    asks: [],
    error: false,
    dropped: false,
  });
});

test('a turn that ended on an error says so; nothing logged before the send counts', async () => {
  const rig = setup();
  await notify(rig, 'blocked', 'an old report');
  const answer = waitFrom(rig);
  ended(rig, true);
  rig.state('kid', 'idle');
  expect(await answer).toMatchObject({ outcome: 'met', reply: null, report: null, error: true });
});

test('a question ends the wait with the question', async () => {
  const rig = setup();
  const answer = waitFrom(rig);
  void rig.handle({ type: 'ask', session: 'kid', question: 'delete the logs?', timeoutMs: 60_000 });
  expect(await answer).toMatchObject({ outcome: 'asked', asks: ['delete the logs?'] });
  rig.asks.close();
});

test('an archived or unknown target ends or is refused', async () => {
  const rig = setup();
  const answer = waitFrom(rig);
  await rig.options.archiveSession('kid');
  expect(await answer).toMatchObject({ outcome: 'archived' });
  await expect(
    scriptWait.wait(rig.options, { type: 'script.wait', target: 'nobody', after: 0 }),
  ).rejects.toThrow(/nobody/u);
});

test('a send whose write was dropped, or after which no turn ended, never ran', async () => {
  const rig = setup();
  say(rig, 'the send stands at the next seq');
  const after = rig.log.lastSeq('kid');
  const answer = waitFrom(rig);
  const payload = { seq: after, by: 'operator', reason: 'interrupt' };
  rig.emit(rig.log.append('kid', { type: 'write.dropped', payload }));
  ended(rig);
  rig.state('kid', 'idle');
  expect(await answer).toMatchObject({ outcome: 'met', dropped: true });
  const unrun = setup();
  const quiet = waitFrom(unrun);
  unrun.state('kid', 'idle');
  expect(await quiet).toMatchObject({ outcome: 'met', reply: null, dropped: true });
});

test("a nudge's own turns are skipped: their reply and error are not the script's", async () => {
  const rig = setup();
  const answer = waitFrom(rig);
  const from = rig.log.lastSeq('kid') + 1;
  say(rig, 'notes saved');
  ended(rig, true);
  rig.held.addSkip('kid', from, rig.log.lastSeq('kid'));
  say(rig, 'the real reply');
  say(rig, '  ');
  ended(rig);
  rig.state('kid', 'idle');
  expect(await answer).toMatchObject({ reply: 'the real reply', error: false, dropped: false });
});

const dropAt = (rig: Rig, seq: number): void => {
  const payload = { seq, by: 'operator', reason: 'interrupt' };
  rig.emit(rig.log.append('kid', { type: 'write.dropped', payload }));
};

test("another write's drop is not the send's", async () => {
  const rig = setup();
  say(rig, 'an earlier write stands here');
  say(rig, 'the send stands at the next seq');
  const after = rig.log.lastSeq('kid');
  const answer = waitFrom(rig);
  dropAt(rig, after - 1);
  ended(rig);
  rig.state('kid', 'idle');
  expect(await answer).toMatchObject({ dropped: false });
});

test("the send's drop counts though a restart's skip range covers it", async () => {
  const rig = setup();
  say(rig, 'the send stands at the next seq');
  const after = rig.log.lastSeq('kid');
  const answer = waitFrom(rig);
  dropAt(rig, after);
  // The turn end only beats the "no turn ended" fallback, so the drop alone must say dropped.
  rig.held.addSkip('kid', after + 1, rig.log.lastSeq('kid'));
  ended(rig);
  rig.state('kid', 'idle');
  expect(await answer).toMatchObject({ dropped: true });
});

test('a wait that times out before any turn ended does not say the message never ran', async () => {
  const rig = setup();
  rig.state('kid', 'running');
  expect(await waitFrom(rig, 1)).toMatchObject({ outcome: 'timeout', dropped: false });
});
