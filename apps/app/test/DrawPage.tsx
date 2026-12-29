// The whole page as it is first drawn, on a box played by hand. Not a test itself.
import type { SessionRow } from '@flux/protocol';
import { renderToStaticMarkup } from 'react-dom/server';

import { Connection } from '../src/connection/connection.ts';
import type { Watched } from '../src/connection/watched.ts';
import { watched } from '../src/connection/watched.ts';
import type { Place } from '../src/page/navigation.ts';
import type { AppParts } from '../src/page/app-parts.ts';
import { appParts } from '../src/page/app-parts.ts';
import { App } from '../src/ui/App.tsx';
import { HandSeam } from './hand-seam.ts';

interface Options {
  open?: string | undefined;
  isPhone?: boolean;
  isTouch?: boolean;
  isVisible?: boolean;
  // What this device has kept of the setting for a send.
  lastMode?: string | null;
  // The list that the box does not give by itself.
  leaves?: string;
}

const none = (): undefined => undefined;

const fixed = <T,>(value: T): Watched<T> => ({ now: () => value, watch: () => none });

export interface DrawnPage {
  seam: HandSeam;
  parts: AppParts;
  draw: () => string;
}

export const drawPage = (
  sessions: SessionRow[],
  {
    open,
    isPhone = false,
    isTouch = isPhone,
    isVisible = true,
    lastMode = null,
    leaves = 'sessions.list',
  }: Options = {},
): DrawnPage => {
  const seam = new HandSeam();
  seam.leaves = leaves;
  const place = watched<Place>({ session: open, isChat: open !== undefined });
  const parts = appParts(new Connection(seam, { version: '3.0.0' }), {
    navigation: {
      now: place.now,
      watch: place.watch,
      open: (session) => {
        place.set({ session, isChat: true });
      },
      openNew: () => {
        place.set({ session: undefined, isChat: true });
      },
      back: () => {
        place.set({ ...place.now(), isChat: false });
      },
    },
    isPhone: fixed(isPhone),
    isTouch: fixed(isTouch),
    isVisible: fixed(isVisible),
    visible: fixed(null),
    lastMode: { now: () => lastMode, set: none },
  });
  seam.line.hello();
  seam.line.answer(seam.line.last('sessions.list'), { sessions });
  return { seam, parts, draw: () => renderToStaticMarkup(<App parts={parts} />) };
};
