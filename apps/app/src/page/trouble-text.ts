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
        'This device was removed. To use it again, run fluxd pair on your computer, and open its link here or put it in the field Pairing link below.';
      return { text, canTry: false, takesLink: true };
    }
    case 'refused': {
      const box = nameOf(trouble.see) ?? trouble.see;
      const text = `Somebody says that this device was removed. To settle it, run fluxd members on ${box}.`;
      return { text, canTry: true };
    }
    case 'said_removed': {
      const by = trouble.by.map(({ id, name }) => name ?? nameOf(id) ?? id).join(', ');
      const says = trouble.by.length === 1 ? 'says' : 'say';
      const text = `${by} ${says} that this device was removed. That may be a lie, so answer below first.`;
      return { text, canTry: true };
    }
    case 'no_box': {
      const text =
        'This app has no box that it can use now. Answer what is asked below. If nothing is asked, run fluxd pair on your box, and open its link here or put it in the field Pairing link below.';
      return { text, canTry: true, takesLink: true };
    }
    case 'other_version': {
      const text =
        'This app and Flux on your box do not fit together. Run fluxd update on that computer, or reload this page for the newest app.';
      return { text, canTry: true };
    }
    default:
      return trouble satisfies never;
  }
};
