// The whole page in a document, on a box played by hand, to click and type in. For a test with
// `// @vitest-environment happy-dom` at its top. Not a test itself.
import { act } from 'react';

import { App } from '../src/ui/App.tsx';
import type { DrawnPage } from './DrawPage.tsx';
import { drawPage } from './DrawPage.tsx';
import { mount } from './mount.ts';

export interface OpenPage extends DrawnPage {
  page: HTMLElement;
  // By its words or its label.
  button: (name: string) => HTMLElement;
  click: (name: string) => void;
  // What the box says, and what comes of it.
  box: (says: () => void) => void;
  settled: () => Promise<void>;
}

export const openPage = (...options: Parameters<typeof drawPage>): OpenPage => {
  const drawn = drawPage(...options);
  const page = mount(<App parts={drawn.parts} />);
  const button = (name: string): HTMLElement => {
    const found = [...page.querySelectorAll('button')].find(
      (one) => one.textContent.trim() === name || one.getAttribute('aria-label') === name,
    );
    if (found === undefined) throw new Error(`there is no button ${name}`);
    return found;
  };
  return {
    ...drawn,
    page,
    button,
    click: (name) => {
      act(() => {
        button(name).click();
      });
    },
    box: (says) => {
      act(says);
    },
    settled: async () => {
      await act(async () => {
        await Promise.resolve();
      });
    },
  };
};
