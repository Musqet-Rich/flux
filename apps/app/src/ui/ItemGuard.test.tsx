import type { ReactElement, ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import { madeRow, noon } from '../../test/made-row.ts';
import { ChatScreen } from './ChatScreen.tsx';
import { ItemGuard } from './ItemGuard.tsx';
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
  const item = { row: madeRow('one'), standing: 'finished', team: [] } as const;
  const actions = { open: vi.fn<() => void>(), menu: vi.fn<() => void>() };
  const li = SessionItem({ item, now: noon, current: nobody, director: nobody, actions });
  const { children } = li.props as { children: ReactNode[] };
  const [first, ...rest] = children;
  expect((first as ReactElement).type).toBe(ItemGuard);
  // The row is in it and not beside it.
  expect(rest).toEqual([null]);
});

test('the title of the open session is in a guard, and the way back is not', () => {
  const found = { row: madeRow('one'), standing: 'finished' } as const;
  const back = vi.fn<() => void>();
  const drawn = ChatScreen({ found, missing: '', isOpen: true, now: noon, back });
  expect(drawn).toMatchObject({
    props: {
      children: [
        {
          props: {
            children: [{ type: 'button' }, { props: { children: { type: ItemGuard } } }],
          },
        },
        {},
      ],
    },
  });
});
