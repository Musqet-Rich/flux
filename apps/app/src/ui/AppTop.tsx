import type { ComponentProps, ReactElement } from 'react';

import { appName } from '../page/app-name.ts';
import type { AppParts } from '../page/app-parts.ts';
import { PageTop } from './PageTop.tsx';
import { ReloadApp } from './ReloadApp.tsx';

interface Props {
  parts: AppParts;
  banner: ComponentProps<typeof PageTop>['banner'];
}

// What the page is called and what goes for all of it: above both screens, and in no window that lies over them.
export const AppTop = ({ parts, banner }: Props): ReactElement => (
  <>
    <h1 className="unseen">{appName(parts.served.own)}</h1>
    <ReloadApp {...{ parts }} canWait />
    <PageTop {...{ parts, banner }} />
  </>
);
