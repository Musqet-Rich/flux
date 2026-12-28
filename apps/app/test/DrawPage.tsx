// The whole page as it is first drawn, on a box played by hand. Not a test itself.
import type { SessionRow } from '@flux/protocol';
import { renderToStaticMarkup } from 'react-dom/server';

import { Connection } from '../src/connection/connection.ts';
import type { Watched } from '../src/connection/watched.ts';
import type { AppParts } from '../src/page/app-parts.ts';
import { appParts } from '../src/page/app-parts.ts';
import { App } from '../src/ui/App.tsx';
import { HandSeam } from './hand-seam.ts';

interface Options {
  open?: string | undefined;
  isPhone?: boolean;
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
  { open, isPhone = false }: Options = {},
): DrawnPage => {
  const seam = new HandSeam();
  seam.leaves = 'sessions.list';
  const place = { session: open, isChat: open !== undefined };
  const parts = appParts(new Connection(seam, { version: '3.0.0' }), {
    navigation: { ...fixed(place), open: none, back: none },
    isPhone: fixed(isPhone),
    isTouch: fixed(isPhone),
    isVisible: fixed(true),
    visible: fixed(null),
  });
  seam.line.hello();
  seam.line.answer(seam.line.last('sessions.list'), { sessions });
  return { seam, parts, draw: () => renderToStaticMarkup(<App parts={parts} />) };
};
