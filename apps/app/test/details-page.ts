// The page at a session on a box called Harbour, with its details open. Not a test itself.
import type { SessionRow, SessionState } from '@flux/protocol';

import { box as home } from './hand-line.ts';
import { madeInfo, madeOffers } from './made-offers.ts';
import { idOf, madeRow, madeState } from './made-row.ts';
import { madeValue } from './made-value.ts';
import type { OpenPage } from './OpenPage.tsx';
import { openPage } from './OpenPage.tsx';

type Options = Parameters<typeof openPage>[1];

export interface DetailsPage extends OpenPage {
  // The panel with them, wherever it is.
  details: () => HTMLElement | null;
  text: () => string;
  // The box says how the session is now.
  goesOn: (state: Partial<SessionState>, more?: Partial<SessionRow>) => void;
  // The newest command, as it was sent.
  sent: () => { id: string; name: string; to: string; args: unknown };
}

export const detailsPage = (
  state: Partial<SessionState> = {},
  { isAwake = true, ...options }: Options & { isAwake?: boolean } = {},
): DetailsPage => {
  const row = madeRow('one', { state: madeState(state) });
  const one = openPage([row, madeRow('two')], { open: idOf('one'), isDetails: true, ...options });
  const { seam } = one;
  one.box(() => {
    seam.line.entries(madeValue(3, 'box.info', madeInfo('Harbour', [madeOffers()])));
    seam.line.live('boxes', { box: home, awake: isAwake });
  });
  const details = (): HTMLElement | null =>
    one.page.querySelector<HTMLElement>('dialog.details, .right');
  return {
    ...one,
    details,
    text: () => details()?.textContent ?? '',
    goesOn: (next, more = {}) => {
      one.box(() => {
        seam.line.live('session', madeRow('one', { state: madeState(next), ...more }));
      });
    },
    sent: () => seam.line.last('command.send').params as ReturnType<DetailsPage['sent']>,
  };
};
