import type { ReactNode } from 'react';
import { Component } from 'react';

interface Props {
  // Which `data-rows` it looks after. The rows in there have `data-row` and can take the focus.
  rows: string;
  // Gives the focus to something else if there is no row after it.
  otherwise: () => void;
  children: ReactNode;
}

interface Before {
  focused: Element;
  // The row it was in, and those after it.
  after: readonly HTMLElement[];
}

// A button that has done its work goes, and takes the focus with it. This gives the focus to its
// row, or to the next one if that has gone too: to the row and not to a button in it, as a second
// press of Enter must not do the same to the next message. A class, as React has nothing else that
// looks at the page just before it changes.
export class RowFocus extends Component<Props> {
  override getSnapshotBeforeUpdate(): Before | null {
    const focused = document.activeElement;
    const all = focused?.closest(`[data-rows="${this.props.rows}"]`);
    if (focused === null || all === undefined || all === null) return null;
    const rows = [...all.querySelectorAll<HTMLElement>('[data-row]')];
    const at = rows.findIndex((row) => row.contains(focused));
    return { focused, after: at === -1 ? [] : rows.slice(at) };
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Before | null): void {
    if (before === null || before.focused.isConnected) return;
    // What came in its place has it already (`open-steps.ts`).
    if (document.activeElement !== document.body) return;
    const next = before.after.find((row) => row.isConnected);
    if (next === undefined) this.props.otherwise();
    else next.focus();
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
