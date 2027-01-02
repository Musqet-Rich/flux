import { buildStamp } from '@flux/protocol';

import { Connection } from '../connection/connection.ts';
import type { Seam } from '../connection/seam.ts';
import { askBeforeLeaving } from '../files/ask-before-leaving.ts';
import { privateFiles } from '../files/private-files.ts';
import type { AppParts } from '../page/app-parts.ts';
import { appParts } from '../page/app-parts.ts';
import { screenOf } from '../page/screen-of.ts';
import { carryOver } from '../update/carry-over.ts';
import { servedApp } from '../update/served-app.ts';
import { onItsWay } from './on-its-way.ts';

// How to open the app on this page, over any way to a box. With one that pretends, nobody is asked
// for notifications, as none could ever come (3-security, 3.9).
export const openApp = (page: Window): ((seam: Seam, isPretend?: boolean) => AppParts) => {
  const { push, ...screen } = screenOf(page);
  const served = servedApp(page);
  // Nobody waits for it: what a page before this one left takes only room.
  void privateFiles.clear();
  return (seam, isPretend = false) => {
    const browser = isPretend ? { ...push.browser, may: () => 'pretend' as const } : push.browser;
    const parts = appParts(
      new Connection(seam, { version: buildStamp.version }),
      { ...screen, push: { ...push, browser }, served },
      seam,
    );
    const written = { ...parts, self: seam.membership?.self };
    carryOver.put(served.written(), written);
    served.handOn(() => (carryOver.hasAny(written) ? carryOver.take(written) : undefined));
    askBeforeLeaving(page, onItsWay(parts));
    return parts;
  };
};
