import type { Watched } from '../connection/watched.ts';
import type { DeviceLook } from './device-look.ts';
import { deviceLook } from './device-look.ts';
import type { KeptText } from './kept-text.ts';
import { keptText } from './kept-text.ts';
import { media } from './media.ts';
import type { Navigation } from './navigation.ts';
import { navigation } from './navigation.ts';
import { pageVisible } from './page-visible.ts';
import type { VisiblePart } from './visible-part.ts';
import { visiblePart } from './visible-part.ts';

// What the browser says of the page.
export interface Screen {
  navigation: Navigation;
  // Whether there is room for one screen only. The same width as in `styles/phone.css`.
  isPhone: Watched<boolean>;
  // Whether it is worked with a finger.
  isTouch: Watched<boolean>;
  isVisible: Watched<boolean>;
  // What the keyboard of a phone leaves free of the page.
  visible: Watched<VisiblePart | null>;
  // What a send did when this device last knew the setting.
  lastMode: KeptText;
  look: DeviceLook;
}

export const screenOf = (page: Window): Screen => ({
  navigation: navigation(page),
  isPhone: media('(max-width: 760px)'),
  isTouch: media('(pointer: coarse)'),
  isVisible: pageVisible(page.document),
  visible: visiblePart(page.visualViewport),
  lastMode: keptText(page, 'flux.send'),
  look: deviceLook.start(page),
});
