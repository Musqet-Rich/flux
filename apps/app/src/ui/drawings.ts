// One line for each drawing in the app, so there are more than a file of code may bring in.
// oxlint-disable import/max-dependencies
import stop from '@phosphor-icons/core/fill/stop-fill.svg?path';
import back from '@phosphor-icons/core/regular/arrow-left.svg?path';
import reply from '@phosphor-icons/core/regular/arrow-bend-up-left.svg?path';
import send from '@phosphor-icons/core/regular/arrow-up.svg?path';
import small from '@phosphor-icons/core/regular/arrows-in-simple.svg?path';
import big from '@phosphor-icons/core/regular/arrows-out-simple.svg?path';
import bell from '@phosphor-icons/core/regular/bell.svg?path';
import down from '@phosphor-icons/core/regular/caret-down.svg?path';
import chevron from '@phosphor-icons/core/regular/caret-right.svg?path';
import chat from '@phosphor-icons/core/regular/chat.svg?path';
import done from '@phosphor-icons/core/regular/check.svg?path';
import copy from '@phosphor-icons/core/regular/copy.svg?path';
import phone from '@phosphor-icons/core/regular/device-mobile.svg?path';
import dots from '@phosphor-icons/core/regular/dots-three.svg?path';
import gear from '@phosphor-icons/core/regular/gear-six.svg?path';
import save from '@phosphor-icons/core/regular/download-simple.svg?path';
import box from '@phosphor-icons/core/regular/hard-drives.svg?path';
import search from '@phosphor-icons/core/regular/magnifying-glass.svg?path';
import clip from '@phosphor-icons/core/regular/paperclip.svg?path';
import edit from '@phosphor-icons/core/regular/pencil-simple.svg?path';
import run from '@phosphor-icons/core/regular/play.svg?path';
import plus from '@phosphor-icons/core/regular/plus.svg?path';
import help from '@phosphor-icons/core/regular/question.svg?path';
import panel from '@phosphor-icons/core/regular/sidebar-simple.svg?path';
import sliders from '@phosphor-icons/core/regular/sliders-horizontal.svg?path';
import sun from '@phosphor-icons/core/regular/sun.svg?path';
import warning from '@phosphor-icons/core/regular/warning.svg?path';
import tool from '@phosphor-icons/core/regular/wrench.svg?path';
import cross from '@phosphor-icons/core/regular/x.svg?path';

// Each by what it means here. One more is its file and its name (ADR 0072).
export const drawings = {
  back,
  chevron,
  down,
  plus,
  dots,
  search,
  chat,
  send,
  // Filled, as the outline of a square would be a box to tick.
  stop,
  run,
  gear,
  sliders,
  tool,
  sun,
  bell,
  panel,
  big,
  small,
  box,
  help,
  phone,
  cross,
  warning,
  copy,
  done,
  save,
  edit,
  reply,
  clip,
} as const;
