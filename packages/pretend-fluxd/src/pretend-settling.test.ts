import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

// Settled by hand, a session has nothing running any more (4-session-life, 2.3).

const preview = `${network.harbour}-preview`;
const left = (app: TestApp): number => (app.row(preview).state?.background ?? []).length;

const put = (app: TestApp, place: string): void => {
  const { place: before, state, stamps } = app.row(preview);
  const value = { ...before, place, turn: state?.turn?.id ?? null };
  const body = { name: 'place', value };
  const stamp = stamps?.place ?? null;
  app.parts('value.set', { kind: 'session.mark', session: preview, body, stamp });
};

test('what it left running ends when it is settled, once, and not when it is snoozed', () => {
  const app = new TestApp();
  put(app, 'snoozed');
  expect(left(app)).toBe(2);
  put(app, 'settled');
  expect(left(app)).toBe(0);
  expect(app.bodies('session.state')).toHaveLength(1);
  put(app, 'settled');
  expect(app.bodies('session.state')).toHaveLength(1);
});

test('a turn that runs goes on, and it ends after that', () => {
  const app = new TestApp();
  const message = { text: 'Is it still there?' };
  app.command(preview, 'session.send', { message, mode: 'queue' });
  put(app, 'settled');
  expect(app.row(preview).state).toMatchObject({ doing: 'turn' });
  expect(left(app)).toBe(2);
  app.clock.pass(60_000);
  expect(app.row(preview).state).toMatchObject({ doing: 'none', run: 'finished' });
  expect(left(app)).toBe(0);
});
