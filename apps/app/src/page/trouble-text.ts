import type { Trouble } from '../line/trouble.ts';
import type { LineText } from './line-text.ts';

// Across the top of the page, for as long as no box can be reached because of it. `nameOf` gives
// what a box calls itself, if that is known.
export const troubleText = (
  trouble: Trouble,
  nameOf: (box: string) => string | undefined,
): LineText['banner'] => {
  switch (trouble.state) {
    case 'none':
      return undefined;
    case 'removed': {
      const text =
        'This device was removed. To use it again, run fluxd pair on your computer and open the link here.';
      return { text, canTry: false };
    }
    case 'refused': {
      const box = nameOf(trouble.see) ?? trouble.see;
      const text = `Somebody says that this device was removed. To settle it, run fluxd members on ${box}.`;
      return { text, canTry: true };
    }
    case 'no_box': {
      const text =
        'Your boxes say of each other that they were removed, so this app uses none of them. Run fluxd members on one that you trust.';
      return { text, canTry: true };
    }
    case 'other_version': {
      const text =
        'This app and Flux on your box do not fit together. Update Flux on the box, or reload this page for the newest app.';
      return { text, canTry: true };
    }
    default:
      return trouble satisfies never;
  }
};
