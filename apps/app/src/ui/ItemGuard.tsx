import type { ReactNode } from 'react';
import { Component } from 'react';

interface Props {
  // What is drawn. With another one it is tried again.
  of: unknown;
  // Shown in place of what cannot be drawn.
  instead: ReactNode;
  children: ReactNode;
}

interface State {
  of: unknown;
  isBroken: boolean;
}

// Keeps a fault inside the one item it is in, so that the rest of the screen stays. React has
// this only as a class.
export class ItemGuard extends Component<Props, State> {
  override state: State = { of: undefined, isBroken: false };

  static getDerivedStateFromError(): Partial<State> {
    return { isBroken: true };
  }

  static getDerivedStateFromProps({ of }: Props, state: State): State | null {
    return of === state.of ? null : { of, isBroken: false };
  }

  override render(): ReactNode {
    return this.state.isBroken ? this.props.instead : this.props.children;
  }
}
