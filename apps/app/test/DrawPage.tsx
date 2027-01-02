// The whole page as it is first drawn, on a box played by hand. Not a test itself.
import type { SessionRow } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { renderToStaticMarkup } from 'react-dom/server';

import { Connection } from '../src/connection/connection.ts';
import type { Watchable, Watched } from '../src/connection/watched.ts';
import { watched } from '../src/connection/watched.ts';
import type { Navigation } from '../src/page/navigation.ts';
import type { Place } from '../src/page/place-address.ts';
import type { AppParts } from '../src/page/app-parts.ts';
import { appParts } from '../src/page/app-parts.ts';
import { App } from '../src/ui/App.tsx';
import { HandSeam } from './hand-seam.ts';
import { plainDevice } from './plain-device.ts';

interface Options {
  open?: string | undefined;
  isPhone?: boolean;
  // The same while it changes.
  phone?: Watched<boolean>;
  // Whether the details have a place beside the chat.
  isRoomy?: boolean;
  isTouch?: boolean;
  isVisible?: boolean;
  // The same while it changes.
  shown?: Watched<boolean>;
  // What this device has kept of the setting for a send.
  lastMode?: string | null;
  // Whether the settings are open.
  settings?: Place['settings'];
  // Whether the details of the session are.
  isDetails?: true | undefined;
  // Who is in the network. Without it the box is a pretend one.
  network?: ConstructorParameters<typeof HandSeam>[0];
  // The list that the box does not give by itself.
  leaves?: string;
  // What the box can do.
  features?: string[];
}

const none = (): undefined => undefined;

const handNavigation = (place: Watchable<Place>): Navigation => ({
  now: place.now,
  watch: place.watch,
  open: (session) => {
    place.set({ ...place.now(), session, isChat: true });
  },
  openNew: () => {
    place.set({ ...place.now(), session: undefined, isChat: true });
  },
  back: () => {
    place.set({ ...place.now(), isChat: false });
  },
  openDetails: () => {
    place.set({ ...place.now(), isDetails: true });
  },
  closeDetails: () => {
    place.set({ ...place.now(), isDetails: undefined, isFile: undefined });
  },
  openFile: () => {
    place.set({ ...place.now(), isFile: true });
  },
  closeFile: () => {
    place.set({ ...place.now(), isFile: undefined });
  },
  openSettings: (page) => {
    place.set({ ...place.now(), settings: { page } });
  },
  backToMenu: () => {
    place.set({ ...place.now(), settings: { page: undefined } });
  },
  closeSettings: () => {
    place.set({ ...place.now(), settings: undefined });
  },
  openSearch: () => {
    place.set({ ...place.now(), isSearch: true });
  },
  closeSearch: () => {
    place.set({ ...place.now(), isSearch: undefined });
  },
  leaveSearch: (then) => {
    place.set({ ...place.now(), isSearch: undefined });
    then();
  },
});

const fixed = <T,>(value: T): Watched<T> => ({ now: () => value, watch: () => none });

export interface DrawnPage {
  seam: HandSeam;
  parts: AppParts;
  served: ReturnType<typeof plainDevice>['served'];
  draw: () => string;
}

export const drawPage = (
  sessions: SessionRow[],
  {
    open,
    isPhone = false,
    phone = fixed(isPhone),
    isRoomy = false,
    isTouch = isPhone,
    isVisible = true,
    shown = fixed(isVisible),
    lastMode = null,
    settings,
    isDetails,
    network,
    leaves = 'sessions.list',
    features = [attachmentLimits.name],
  }: Options = {},
): DrawnPage => {
  const seam = new HandSeam(network);
  const device = plainDevice();
  seam.leaves = leaves;
  const place = watched<Place>({ session: open, isChat: open !== undefined, isDetails, settings });
  const parts = appParts(
    new Connection(seam, { version: '3.0.0' }),
    {
      navigation: handNavigation(place),
      isPhone: phone,
      isRoomy: fixed(isRoomy),
      isTouch: fixed(isTouch),
      isVisible: shown,
      visible: fixed(null),
      lastMode: { now: () => lastMode, set: none },
      ...device,
    },
    seam,
  );
  seam.line.hello({ features });
  seam.line.answer(seam.line.last('sessions.list'), { sessions });
  return {
    seam,
    parts,
    served: device.served,
    draw: () => renderToStaticMarkup(<App parts={parts} />),
  };
};
