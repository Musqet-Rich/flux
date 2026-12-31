import { buildStamp } from '@flux/protocol';
import type { ReactElement, ReactNode } from 'react';

import { appName } from '../page/app-name.ts';

interface Props {
  title: string;
  children?: ReactNode;
  // Buttons.
  actions?: ReactNode;
}

// A page with one thing to say, before there is an app. A screen reader says what changes in it.
export const FirstScreen = ({ title, children, actions }: Props): ReactElement => (
  <main className="first">
    <h1 className="ttl">{appName(buildStamp.version)}</h1>
    <output>
      <h2 className="ttl">{title}</h2>
      {children}
    </output>
    {actions}
  </main>
);
