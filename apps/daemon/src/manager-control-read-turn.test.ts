import { expect, test } from 'vitest';

import { readTurnRig, until } from '../test/read-turn-rig.ts';
import { tempWorktree } from '../test/temp-worktree.ts';
import { nudgeTexts } from './nudge-texts.ts';

// The field report (ADR 0046): right after flux_session_send, v1's flux_session_read said "(no recent
// activity)" and showed the previous answer while the worker was on the new message. The send was
// held while the worker saved its notes and compacted (ADR 0042 § 20): the notes turn's rows fill
// the digest's window and are skipped, so the held write falls out of the window behind them, and
// the old digest said nothing of the state or the write. Here the real supervisor, sequence and
// manager read run it end to end, read at each phase: notes step, compaction step, the held
// write's own turn, and idle.

const model = 'claude-opus-5';
const ended = { type: 'turn.ended', payload: {} } as const;
const reply = (text: string) => ({ type: 'msg.assistant', payload: { text } }) as const;

const tools = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    events: [
      {
        type: 'tool.start' as const,
        payload: { toolId: String(i), name: 'Edit', input: {}, summary: `notes ${String(i)}` },
      },
    ],
  }));

// A first turn ends over the high threshold, so the next write starts a nudge sequence; returns
// its reply's seq.
const firstTurn = async (h: Awaited<ReturnType<typeof readTurnRig>>): Promise<string> => {
  await h.supervisor.send('build it', [], [], null, [], 'operator');
  h.print(
    { events: [], context: { tokens: 20_000, model } },
    { events: [reply('built it')] },
    { events: [ended], turnEnded: true },
  );
  await until(() => h.supervisor.state() === 'idle');
  return String(h.log.lastOfType('s1', 'msg.assistant')?.seq);
};

// The held write's turn ends: the read says idle and the reply is the turn's own, unlabelled.
const idleAfter = async (h: Awaited<ReturnType<typeof readTurnRig>>): Promise<void> => {
  h.print({ events: [reply('went on')] }, { events: [ended], turnEnded: true });
  await until(() => h.supervisor.state() === 'idle');
  const done = await h.read();
  expect(done.digest).toMatch(/^state: idle\n/u);
  expect(done.digest).toContain('assistant: went on');
  expect(done.digest).toMatch(/last assistant message \(seq \d+, in full\):\nwent on$/u);
};

test('a read through hold, nudge, compaction and delivery always says what the worker is on', async () => {
  const h = await readTurnRig(await tempWorktree());
  const built = await firstTurn(h);

  const { seq } = (await h.send('go on')) as { seq: number };
  expect(h.sent).toEqual(['build it', nudgeTexts.nudge(20_000)]);
  const notes = await h.read();
  expect(notes.digest).toMatch(/^state: running, on flux's notes step\n/u);
  expect(notes.digest).toContain(
    `held while it compacts: message ${String(seq)} from manager mgr\n`,
  );
  expect(notes.digest).toContain(
    `last assistant message (seq ${built}, a newer message seq ${String(seq)} came after it, in full):`,
  );
  expect(notes.pending).toEqual([{ seq, from: 'manager:mgr', why: 'held' }]);

  // The notes turn runs past the digest's window, then the compaction goes.
  h.print(...tools(45), { events: [reply('notes written')] }, { events: [ended], turnEnded: true });
  await until(() => h.sent.length === 3);
  const compacting = await h.read();
  expect(compacting.digest).toMatch(/^state: running, on flux's compaction step\n/u);
  expect(compacting.digest).toContain(`held while it compacts: message ${String(seq)}`);
  expect(compacting.digest).not.toContain('no recent activity');

  // The compaction lands and ends: the held write goes out as a turn of its own.
  h.print({ events: [], compacting: true }, { events: [], compacted: { postTokens: 5_000 } });
  h.print({ events: [ended], turnEnded: true });
  await until(() => h.sent.length === 4);
  const working = await h.read();
  expect(working.digest).toMatch(
    new RegExp(
      `^state: running, on message ${String(seq)} from manager mgr, delivered \\d+s ago\\n`,
      'u',
    ),
  );
  expect(working.digest).toContain('(no new activity; the session is running)');
  expect(working.digest).toContain(
    `last assistant message (seq ${built}, before the current message seq ${String(seq)}, in full):\nbuilt it`,
  );
  expect(working.pending).toEqual([]);

  await idleAfter(h);
});
