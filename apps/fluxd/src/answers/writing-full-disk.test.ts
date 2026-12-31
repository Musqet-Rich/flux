// @full-writes
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { DiskFullError } from '../log/disk-full-error.ts';

test('a full disk is said, and with room again the same thing goes through', async () => {
  const { store, session, greeted, warnings } = await answersWorld();
  const app = greeted();
  const id = 'c'.repeat(22);
  const args = { message: { text: 'Hello' }, mode: 'queue' };
  const sent = { id, to: session, name: 'session.send', args, until: 2_000_000 };
  const { append } = store;
  store.append = () => {
    throw new DiskFullError(undefined);
  };
  const body = { name: 'settle-after', value: 5 };
  expect(app.refusal('command.send', sent)).toBe('disk_full');
  expect(app.refusal('value.set', { kind: 'setting', stamp: null, body })).toBe('disk_full');
  store.append = append;
  app.request('command.send', sent);
  expect(store.command(id)?.body.to).toBe(session);
  expect(warnings).toEqual([]);
});
