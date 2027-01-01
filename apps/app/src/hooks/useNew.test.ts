// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, onTestFinished, test } from 'vitest';

import { box as home } from '../../test/hand-line.ts';
import { noon } from '../../test/made-row.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { goodAccount, newScreen } from '../../test/new-screen.ts';
import type { PaysThere } from '../new/who-pays-there.ts';
import { useNew } from './useNew.ts';

// What the screen is told of who pays, each time anew.
const paysOf = ({ parts }: NewPage): (() => PaysThere | undefined) => {
  let last: PaysThere | undefined;
  const Probe = (): null => {
    last = useNew(parts, noon).pays;
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() => {
    root.render(createElement(Probe));
  });
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
  });
  return () => last;
};

test('who pays is as usual only while the line is up, as it may have changed since', () => {
  const one = newScreen();
  const pays = paysOf(one);
  const says = (): void => {
    one.says(
      ['account', goodAccount],
      ['account.state', { account: goodAccount.id, signedIn: true, readAt: noon }],
    );
  };
  says();
  const lines = [{ text: 'Uses the subscription Work plan.', costs: false }];
  expect(pays()).toEqual({ lines, isUsual: true });
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(pays()).toEqual({ lines, isUsual: false });
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
    one.seam.line.answer(one.seam.line.last('sessions.list'), { sessions: [] });
    one.seam.line.live('boxes', { box: home, awake: true });
  });
  says();
  expect(pays()).toEqual({ lines, isUsual: true });
});

test('nor is it as usual before the box has said it', () => {
  const pays = paysOf(newScreen({ leaves: 'values.list' }));
  expect(pays()).toMatchObject({
    lines: [{ text: 'Waiting for your box to say who pays.' }],
    isUsual: false,
  });
});
