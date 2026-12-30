import type { ReactElement, ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import { drawPage } from '../../test/DrawPage.tsx';
import { madeRow, noon } from '../../test/made-row.ts';
import { listActions } from '../../test/list-actions.ts';
import { findSession } from '../list/find-session.ts';
import { ChatScreen } from './ChatScreen.tsx';
import { ItemGuard } from './ItemGuard.tsx';
import { ScreenBar } from './ScreenBar.tsx';
import { SessionItem } from './SessionItem.tsx';

const guard = (of: unknown): ItemGuard =>
  new ItemGuard({ of, instead: 'broken', children: 'fine' });

test('shows something else in place of what broke, until there is a new one to draw', () => {
  const one = guard('old');
  expect(one.render()).toBe('fine');
  one.state = { ...one.state, ...ItemGuard.getDerivedStateFromError() };
  expect(one.render()).toBe('broken');
  const broken = { of: 'old', isBroken: true };
  expect(ItemGuard.getDerivedStateFromProps(one.props, broken)).toBeNull();
  const next = ItemGuard.getDerivedStateFromProps({ ...one.props, of: 'new' }, broken);
  expect(next).toEqual({ of: 'new', isBroken: false });
});

// Drawing on a server, as the other tests do, knows no guards, so this looks at how it is built.
test('each session of the list is inside a guard of its own', () => {
  const nobody = undefined;
  const about = {
    standing: 'finished',
    canPutAway: true,
    canMove: true,
    isDone: true,
    needsYou: false,
    key: 0,
  } as const;
  const item = { ...about, row: madeRow('one'), team: [] };
  const actions = listActions();
  const li = SessionItem({ item, now: noon, current: nobody, director: nobody, actions });
  const { children } = li.props as { children: ReactNode[] };
  const [first, ...rest] = children;
  expect((first as ReactElement).type).toBe(ItemGuard);
  // The row is in it and not beside it.
  expect(rest).toEqual([null]);
});

test('the title and the chat of the open session are each in a guard, the way back is not', () => {
  const { parts } = drawPage([]);
  const row = madeRow('one');
  const judge = { now: noon, settleAfter: 3, leads: new Set<string>() };
  const drawn = ChatScreen({
    parts,
    found: findSession(row.session, [row], [], judge),
    missing: '',
    isShown: true,
    now: noon,
    mode: 'steer',
    released: vi.fn<() => void>(),
  });
  // Each is tried again with another session, or when this one changes.
  const guarded = { type: ItemGuard, props: { of: row } };
  const bar = { type: ScreenBar, props: { children: guarded } };
  expect(drawn).toMatchObject({ props: { children: [bar, guarded] } });
});
