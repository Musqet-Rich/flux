import { expect, test, vi } from 'vitest';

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
      asking: false,
      idle: false,
    },
    { session: 'b', tasks: [], asking: true, idle: false },
  ],
};

test('each stopped session is sent one message naming the versions and its stopped tasks', async () => {
  const sent: { session: string; text: string }[] = [];
  await tellUpdated(updated, {
    version: '1.6.0',
    routed: new Set(),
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
  expect(b?.text).toContain('Your open question (flux_ask) was cancelled');
});

test('the extra section is appended last, and a marker without versions still reads', () => {
  const stopped = { session: 'a', tasks: [], asking: false, idle: false };
  const to = { from: null, to: '1.6.0' };
  const text = updateTexts.restarted(to, stopped, false, "What's new: x");
  expect(text.startsWith('Flux: Flux was updated to 1.6.0,')).toBe(true);
  expect(text.endsWith("\n\nWhat's new: x")).toBe(true);
  const plain = updateTexts.restarted(to, stopped, false);
  expect(updateTexts.restarted(to, stopped, false, '')).toBe(plain);
});

// ADR 0042 § 12: a session whose stopped turn was its manager's is told to leave the work to the
// manager, which the start left a `restarted` entry; only an unrouted one carries on.
test('a routed session is told not to resume, and an idle one only to re-arm its timers', async () => {
  const sent = new Map<string, string>();
  const stopped = {
    from: '1.5.0',
    to: '1.6.0',
    sessions: [
      { session: 'w', tasks: [{ description: 'Explore the repo' }], asking: false, idle: false },
      { session: 'i', tasks: [], asking: false, idle: true },
    ],
  };
  await tellUpdated(stopped, {
    version: '1.6.0',
    routed: new Set(['w']),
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
  expect(updateTexts.isOwn('Flux: your context is 100k tokens.')).toBe(false);
});

test('a send that fails loses only that message', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const send = vi
    .fn<(session: string, text: string) => Promise<unknown>>()
    .mockRejectedValueOnce(new Error('gone'))
    .mockResolvedValueOnce(null);
  await tellUpdated(updated, { version: '1.6.0', send, routed: new Set() });
  expect(send.mock.calls.map(([session]) => session)).toEqual(['a', 'b']);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('session a: update message not sent'));
  error.mockRestore();
});

test('the warning rounds the time left up to whole minutes', () => {
  expect(updateTexts.warning('1.5.0', '1.6.0', 10_000)).toContain('in about a minute,');
  expect(updateTexts.warning('1.5.0', '1.6.0', 9.5 * 60_000)).toContain('in about 10 minutes,');
});
