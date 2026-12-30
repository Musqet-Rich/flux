import { expect, test } from 'vitest';

import { type Asked, lastDone, readWorld } from '../../test/read-world.ts';

const refused = { state: 'refused', code: 'not_possible' } as const;
const stop: Asked = { args: { turn: 't1' } };

test('who stopped a session, or had it go on since, is what came last', async () => {
  const { box, add, asked, manager, read } = await readWorld();
  const web = add('web', manager);
  const by = `session:${manager}`;
  const last = (): string | undefined => lastDone(box, web);
  expect(last()).toBeUndefined();
  asked(web, 'session.model');
  expect(last()).toBeUndefined();
  asked(web, 'session.stop', { ...stop, by });
  expect(last()).toBe(`stopped by ${manager}`);
  expect((await read()).text).toContain('Stopped by you just now.');
  asked(web, 'session.continue');
  expect(last()).toBe('started by operator');
  expect((await read()).text).not.toContain('Stopped');
  // It had begun to stop when fluxd went down.
  asked(web, 'session.stop', { ...stop, result: { state: 'failed', code: 'interrupted' } });
  expect(last()).toBe('stopped by operator');
  // Neither has it go on: one that is only to be known, and one that was refused.
  asked(web, 'session.send', { by, args: { message: { text: 'a' }, onlyToKnow: true } });
  asked(web, 'session.send', { by, args: { message: { text: 'a' } }, result: refused });
  expect((await read()).text).toContain(
    'Stopped by the operator just now: leave it unless they ask.',
  );
  asked(web, 'session.send', { by, args: { message: { text: 'a' } } });
  expect(last()).toBe(`started by ${manager}`);
  asked(web, 'session.stop', { ...stop, by: 'session:'.concat(add('boss of it')) });
  expect((await read()).text).toContain('Stopped by another session that leads it just now.');
  asked(web, 'queue.now');
  expect(last()).toBe('started by operator');
});

test('a Stop of the operator that came second for the same turn counts, and one for another does not', async () => {
  const { box, add, asked, manager } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  const by = `session:${manager}`;
  for (const [session, turn] of [
    [web, 't1'],
    [api, 't2'],
  ] as const) {
    asked(session, 'session.stop', { ...stop, by });
    asked(session, 'session.stop', { args: { turn }, result: refused });
    asked(session, 'session.stop', { ...stop, by, result: refused });
  }
  expect(lastDone(box, web)).toBe('stopped by operator');
  // Only the operator's does.
  const other = add('its lead before');
  asked(web, 'session.stop', { args: { turn: 't3' }, by: `session:${other}` });
  asked(web, 'session.stop', { args: { turn: 't3' }, by, result: refused });
  expect(lastDone(box, web)).toBe(`stopped by ${other}`);
  expect(lastDone(box, api)).toBe(`stopped by ${manager}`);
});
