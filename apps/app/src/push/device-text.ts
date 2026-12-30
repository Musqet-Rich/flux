import { reasonOf } from '../chat/reason-of.ts';
import type { PushMay } from './push-browser.ts';
import type { PushView } from './push-sign-ups.ts';

const cannot: Partial<Record<PushMay, string>> = {
  pretend: 'These boxes are made up, so no notification comes from them.',
  insecure:
    'A browser gives notifications only to a page that came over https, and this one did not.',
  'home-screen':
    'On an iPhone or iPad, Flux gets notifications only from the home screen. Tap Share, then Add to Home Screen, and open Flux from there. It is a device of its own then: make a new link on your computer, copy it without opening it, put it in the field Pairing link there, and tap Pair. This has not been tried on a real iPhone or iPad yet.',
  impossible: 'This browser cannot get notifications.',
  refused:
    'This browser does not let Flux show notifications. Allow them in the settings of the browser for this site, then come back here.',
};

const working: Record<Exclude<PushView['is'], 'failed'>, string> = {
  off: 'This device gets no notifications. When you turn them on, the browser asks whether Flux may show them.',
  starting: 'Turning on.',
  on: 'This device gets notifications, also while Flux is closed.',
  ending: 'Off on this device. Your boxes are told as soon as one can be reached.',
};

// How the notifications of this device stand, in words.
const say = ({ may, is, code }: PushView): string => {
  const why = cannot[may];
  if (why !== undefined) return why;
  if (is !== 'failed') return working[is];
  return code === 'browser'
    ? 'Not turned on: the browser could not sign up. Try again in a while.'
    : `Not turned on: ${reasonOf(code)}.`;
};

export const deviceText: { say: typeof say; canTurnOn: (view: PushView) => boolean } = {
  say,
  canTurnOn: ({ may }) => cannot[may] === undefined,
};
