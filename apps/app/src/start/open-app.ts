import { Connection } from '../connection/connection.ts';
import type { Seam } from '../connection/seam.ts';
import type { AppParts } from '../page/app-parts.ts';
import { appParts } from '../page/app-parts.ts';
import { screenOf } from '../page/screen-of.ts';

// How to open the app on this page, over any way to a box.
export const openApp = (page: Window): ((seam: Seam) => AppParts) => {
  const screen = screenOf(page);
  return (seam) => appParts(new Connection(seam, { version: '3.0.0' }), screen, seam.trouble);
};
