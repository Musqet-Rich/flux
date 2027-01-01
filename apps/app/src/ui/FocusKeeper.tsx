import type { ReactNode } from 'react';
import { Component, createRef } from 'react';

import { nextFocus } from '../page/next-focus.ts';
import { openRow } from '../page/open-row.ts';

interface Before {
  // Takes the open one along.
  follow: () => void;
  had: Focused | null;
}

interface Props {
  children: ReactNode;
}

interface Focused {
  focused: Element;
  group: Element | null;
  rows: readonly HTMLElement[];
  at: number;
}

// A row that goes to another group is made anew there, and takes the focus with it when it goes.
// This gives the focus to the next row of its group, or to the title of a group. Only the row of the open
// session keeps it, as the operator is at work there. A class, as React
// has nothing else that looks at the page just before it changes.
export class FocusKeeper extends Component<Props> {
  readonly list = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): Before | null {
    const list = this.list.current;
    return list === null
      ? null
      : { follow: openRow(list, list.closest('.scroll')), had: this.#focused() };
  }

  #focused(): Focused | null {
    const focused = document.activeElement;
    if (focused === null || this.list.current?.contains(focused) !== true) return null;
    const group = focused.closest('section');
    const rows = [...(group?.querySelectorAll<HTMLElement>('.row') ?? [])];
    return { focused, group, rows, at: rows.findIndex((row) => row.contains(focused)) };
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Before | null): void {
    before?.follow();
    const had = before?.had;
    if (!had || had.focused.isConnected) return;
    // It went along with the open one.
    if (this.list.current?.contains(document.activeElement) === true) return;
    const { group, rows, at } = had;
    const row = nextFocus(rows, at)?.querySelector<HTMLElement>('.main');
    const place = group?.isConnected === true ? group : this.list.current;
    (row ?? place?.querySelector('h2'))?.focus();
  }

  override render(): ReactNode {
    return <div ref={this.list}>{this.props.children}</div>;
  }
}
