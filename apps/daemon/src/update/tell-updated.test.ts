import { expect, test, vi } from 'vitest';

import type { TellDeps } from './tell-updated.ts';
import { tellUpdated } from './tell-updated.ts';
import { updateTexts } from './update-texts.ts';

// ADR 0048: after a self-update's restart each session it stopped is told once, as the box, what
// changed and which of its tasks were stopped.

const updated = {
  from: '1.5.0',
  to: '1.6.0',
  sessions: [
    {
      session: 'a',
      tasks: [
        { description: 'Build the login form', agentType: 'builder' },
        { description: 'npm run dev' },
      ],
      idle: false,
      running: false,
    },
    { session: 'b', tasks: [], asking: true as const, idle: false, running: false },
  ],
};

test('each stopped session is sent one message naming the versions and its stopped tasks', async () => {
  const sent: { session: string; text: string }[] = [];
  await tellUpdated(updated, {
    version: '1.6.0',
    told: { restarted: [], resuming: [] },
    send: (session, text) => {
      sent.push({ session, text });
      return Promise.resolve();
    },
  });
  expect(sent.map((s) => s.session)).toEqual(['a', 'b']);
  const [a, b] = sent;
  expect(a?.text).toContain('Flux was updated from 1.5.0 to 1.6.0');
  expect(a?.text).toContain('- Build the login form (builder)\n- npm run dev');
  expect(a?.text).toContain('Re-arm any timer');
  expect(a?.text).not.toContain('flux_ask');
  expect(b?.text).toContain('No background task or subagent of yours was open.');
  expect(b?.text).toContain(
    'Your open question (flux_ask) was cancelled, and flux_ask is gone: if you still need the answer, ask it in your reply.',
  );
});

test('the extra section is appended last, and a marker without versions still reads', () => {
  const stopped = { session: 'a', tasks: [], idle: false, running: false };
  const to = { from: null, to: '1.6.0' };
  const text = updateTexts.restarted(to, stopped, 'resume', "What's new: x");
  expect(text.startsWith('Flux: Flux was updated to 1.6.0,')).toBe(true);
  expect(text.endsWith("\n\nWhat's new: x")).toBe(true);
  const plain = updateTexts.restarted(to, stopped, 'resume');
  expect(updateTexts.restarted(to, stopped, 'resume', '')).toBe(plain);
});

// ADR 0042 § 12: a session whose stopped turn was its manager's is told to leave the work to the
// manager, which the start left a `restarted` entry; only an unrouted one carries on.
test('a routed session is told not to resume, and an idle one only to re-arm its timers', async () => {
  const sent = new Map<string, string>();
  const stopped = {
    from: '1.5.0',
    to: '1.6.0',
    sessions: [
      {
        session: 'w',
        tasks: [{ description: 'Explore the repo' }],
        idle: false,
        running: false,
      },
      { session: 'i', tasks: [], idle: true, running: false },
    ],
  };
  // No notes: the real what's-new section for 1.6.0 would put its own wording in the message.
  await tellUpdated(stopped, {
    version: '1.6.0',
    notes: [],
    told: { restarted: ['w'], resuming: [] },
    send: (session, text) => {
      sent.set(session, text);
      return Promise.resolve();
    },
  });
  const worker = sent.get('w') as string;
  expect(worker).toContain('- Explore the repo');
  expect(worker).toContain('Your manager has been told you restarted');
  expect(worker).toContain(
    'Do not resume the task you were on or restart its tasks; end your turn.',
  );
  expect(worker).not.toContain('carry on');
  const idle = sent.get('i') as string;
  expect(idle).toContain('Flux was updated from 1.5.0 to 1.6.0');
  expect(idle).toContain('Re-arm any timer or scheduled wake-up you had set');
  expect(idle).toContain('Otherwise end your turn.');
  expect(idle).not.toContain('carry on');
  expect([updateTexts.isOwn(worker), updateTexts.isOwn(idle)]).toEqual([true, true]);
  expect(updateTexts.isOwn(updateTexts.warning('1.5.0', '1.6.0', 1))).toBe(true);
  expect(updateTexts.isOwn(updateTexts.abandoned('1.5.0', '1.6.0'))).toBe(true);
  expect(updateTexts.isOwn('Flux: your context is 100k tokens.')).toBe(false);
});

// A turn the cap or the operator's now cut off: the tool call it was in (a `flux_pr`) saw only
// its connection close.
test('a session stopped mid-turn is told to call its interrupted tool again, unless routed', () => {
  const versions = { from: '1.5.0', to: '1.6.0' };
  const line = 'was interrupted with an error such as "Connection closed"; call it again.';
  const mid = { session: 'a', tasks: [], idle: false, running: true };
  expect(updateTexts.restarted(versions, mid, 'resume')).toContain(
    `Any tool call you were in when the daemon stopped (for example flux_pr or another Flux tool) ${line}`,
  );
  expect(updateTexts.restarted(versions, { ...mid, running: false }, 'resume')).not.toContain(line);
  // A routed worker stands down: it must not call anything again.
  expect(updateTexts.restarted(versions, mid, 'wait')).not.toContain(line);
});

// ADR 0048 § 6: the turn a child resumes in by itself is reported, so it is not the box's `self`.
test('a child that resumes itself is asked for a report, in an `update` write', async () => {
  const send = vi.fn<TellDeps['send']>().mockResolvedValue(null);
  await tellUpdated(updated, {
    version: '1.6.0',
    send,
    told: { restarted: [], resuming: ['a'] },
    notes: [],
  });
  expect(send.mock.calls.map(([session, , from]) => [session, from])).toEqual([
    ['a', 'update'],
    ['b', 'other'],
  ]);
  const asks = send.mock.calls.map(([, text]) => text.includes('finish it with one flux_report'));
  expect(asks).toEqual([true, false]);
  const asking = { session: 'a', tasks: [], asking: true as const, idle: false, running: true };
  expect(updateTexts.restarted({ from: null, to: '1.6.0' }, asking, 'report')).toContain(
    'make it a flux_report question',
  );
});

// ADR 0063 slice 9: a cancelled flux_ask is named either way; a routed session asks again through
// its report, an unrouted one in its reply.
test('a session whose flux_ask was cancelled is told so, routed or not', () => {
  const versions = { from: '1.5.0', to: '1.6.0' };
  const asking = { session: 'b', tasks: [], asking: true as const, idle: false, running: false };
  expect(updateTexts.restarted(versions, asking, 'resume')).toContain('ask it in your reply');
  expect(updateTexts.restarted(versions, asking, 'wait')).toContain(
    'make it a flux_report question',
  );
  const quiet = { session: 'b', tasks: [], idle: false, running: false };
  expect(updateTexts.restarted(versions, quiet, 'wait')).not.toContain('flux_ask');
});

test('each message ends with what is new since the version it replaced (ADR 0051)', async () => {
  const send = vi.fn<(session: string, text: string) => Promise<unknown>>().mockResolvedValue(null);
  const notes = [{ version: '1.6.0', bullets: ['Shiny'] }];
  await tellUpdated(updated, {
    version: '1.6.0',
    send,
    told: { restarted: ['b'], resuming: [] },
    notes,
  });
  const texts = send.mock.calls.map(([, text]) => text);
  expect(texts.every((text) => text.endsWith('\n\nNew in v1.6.0:\n- Shiny'))).toBe(true);
});

test('a send that fails loses only that message', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const send = vi
    .fn<(session: string, text: string) => Promise<unknown>>()
    .mockRejectedValueOnce(new Error('gone'))
    .mockResolvedValueOnce(null);
  await tellUpdated(updated, { version: '1.6.0', send, told: { restarted: [], resuming: [] } });
  expect(send.mock.calls.map(([session]) => session)).toEqual(['a', 'b']);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('session a: update message not sent'));
  error.mockRestore();
});

test('the warning rounds the time left up to whole minutes', () => {
  expect(updateTexts.warning('1.5.0', '1.6.0', 10_000)).toContain('in about a minute,');
  expect(updateTexts.warning('1.5.0', '1.6.0', 9.5 * 60_000)).toContain('in about 10 minutes,');
});
