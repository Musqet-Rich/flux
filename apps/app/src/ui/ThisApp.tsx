import { buildStamp } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { versionText } from '../page/version-text.ts';
import { ReloadApp } from './ReloadApp.tsx';

// Which app this is, and the way to a newer one, also for whoever has put that off.
export const ThisApp = ({ parts }: { parts: AppParts }): ReactElement => (
  <>
    <p className="muted">{versionText(buildStamp)}</p>
    <ReloadApp {...{ parts }} />
  </>
);
