// Files as a person gives them to the page, and what comes into sight, by hand. Not a test itself.
import { act } from 'react';
import { onTestFinished, vi } from 'vitest';

import type { OpenPage } from './OpenPage.tsx';

export const textFile = (name: string, content = 'abc'): File =>
  new File([content], name, { type: 'text/plain' });

// Until this holds of the page. What React draws is only there after an `act`.
export const until = (holds: () => void): Promise<void> =>
  vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve();
    });
    holds();
  });

const untilReady = (page: HTMLElement): Promise<void> =>
  until(() => {
    if (page.textContent.includes('Being made ready')) throw new Error('still made ready');
  });

// What the pointer says that the page would do with the files that are held over it.
export interface Held {
  dropEffect?: string;
}

// An event with files as a browser makes it, on what is found by `at`. Gives back whether the page
// kept the browser from its own way with them.
export const giveFiles = async (
  { page }: OpenPage,
  type: 'paste' | 'drop' | 'dragover',
  files: readonly File[],
  types: readonly string[] = ['Files'],
  held: Held = {},
): Promise<boolean> => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const transfer = Object.assign(held, { files, types });
  Object.assign(event, { [type === 'paste' ? 'clipboardData' : 'dataTransfer']: transfer });
  act(() => {
    page.querySelector('textarea')?.dispatchEvent(event);
  });
  await untilReady(page);
  return event.defaultPrevented;
};

// As the window that the browser opens for it gives them.
export const chooseFiles = async ({ page }: OpenPage, files: readonly File[]): Promise<void> => {
  const input = page.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('there is nothing to choose files with');
  act(() => {
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await untilReady(page);
};

// Nothing is in sight until `show`.
export const handSight = (): { show: () => void } => {
  const all = new Set<() => void>();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      readonly #seen: () => void;
      constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
        this.#seen = () => {
          tell([{ isIntersecting: true }]);
        };
      }
      observe(): void {
        all.add(this.#seen);
      }
      disconnect(): void {
        all.delete(this.#seen);
      }
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return {
    show: () => {
      act(() => {
        for (const seen of all) seen();
      });
    },
  };
};
