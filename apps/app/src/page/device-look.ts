import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { keptText } from './kept-text.ts';

export type LightOrDark = 'system' | 'light' | 'dark';

// How the page looks on this device, from before the first box is reached.
export interface DeviceLook {
  mode: Watched<LightOrDark>;
  setMode: (mode: LightOrDark) => void;
  // Of the text, in px if the browser's own size is the usual one.
  size: Watched<number>;
  setSize: (size: number) => void;
}

type Page = Pick<Window, 'localStorage'> & {
  document: { documentElement: Pick<HTMLElement, 'dataset' | 'style'> };
};

const [smallest, usual, largest] = [13, 15, 19];

const readMode = (text: string | null): LightOrDark =>
  text === 'light' || text === 'dark' ? text : 'system';

const readSize = (text: string | null): number => {
  const size = Number(text);
  return Number.isInteger(size) && size >= smallest && size <= largest ? size : usual;
};

const start = (page: Page): DeviceLook => {
  const [keptMode, keptSize] = [keptText(page, 'flux.theme'), keptText(page, 'flux.text-size')];
  const mode = watched(readMode(keptMode.now()));
  const size = watched(readSize(keptSize.now()));
  const paint = (): void => {
    const { dataset, style } = page.document.documentElement;
    dataset['theme'] = mode.now();
    // A share of the browser's own size, as in `styles/theme.css`.
    if (size.now() === usual) style.removeProperty('--fs');
    else style.setProperty('--fs', `${String(size.now() / 16)}rem`);
  };
  paint();
  return {
    mode,
    setMode: (next) => {
      if (next === mode.now()) return;
      mode.set(next);
      keptMode.set(next);
      paint();
    },
    size,
    setSize: (next) => {
      size.set(Math.min(largest, Math.max(smallest, next)));
      keptSize.set(String(size.now()));
      paint();
    },
  };
};

export const deviceLook: {
  start: typeof start;
  smallest: number;
  usual: number;
  largest: number;
} = { start, smallest, usual, largest };
