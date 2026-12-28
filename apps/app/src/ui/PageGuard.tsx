import type { ReactElement, ReactNode } from 'react';

import { ItemGuard } from './ItemGuard.tsx';

// The last one, so that a fault nobody caught says so and leaves no empty page.
export const PageGuard = ({ children }: { children?: ReactNode }): ReactElement => (
  <ItemGuard of={null} instead={<p className="nothing">Something broke here. Reload this page.</p>}>
    {children}
  </ItemGuard>
);
