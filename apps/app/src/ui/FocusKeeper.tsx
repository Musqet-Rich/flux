import type { ReactNode } from 'react';
import { Component, createRef } from 'react';

import { nextFocus } from '../page/next-focus.ts';

interface Props {
  children: ReactNode;
}

interface Before {
  focused: Element;
  group: Element | null;
  rows: readonly HTMLElement[];
  at: number;
}

// A row that goes to another group is made anew there, and takes the focus with it when it goes.
// This gives the focus to the next row of its group, or to the title of a group. A class, as React
// has nothing else that looks at the page just before it changes.
export class FocusKeeper extends Component<Props> {
  readonly list = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): Before | null {
    const focused = document.activeElement;
    if (focused === null || this.list.current?.contains(focused) !== true) return null;
    const group = focused.closest('section');
    const rows = [...(group?.querySelectorAll<HTMLElement>('.row') ?? [])];
    return { focused, group, rows, at: rows.findIndex((row) => row.contains(focused)) };
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Before | null): void {
    if (before === null || before.focused.isConnected) return;
    const { group, rows, at } = before;
    const row = nextFocus(rows, at)?.querySelector<HTMLElement>('.main');
    const place = group?.isConnected === true ? group : this.list.current;
    (row ?? place?.querySelector('h2'))?.focus();
  }

  override render(): ReactNode {
    return <div ref={this.list}>{this.props.children}</div>;
  }
}
