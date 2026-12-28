// Puts something in the document as the page does, and takes it out after the test. Not a test
// itself.
import type { ReactNode } from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { onTestFinished, vi } from 'vitest';

export const mount = (what: ReactNode): HTMLElement => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = document.createElement('div');
  document.body.append(page);
  // A guard that catches something is no news to a test.
  const root = createRoot(page, { onCaughtError: vi.fn<() => void>() });
  act(() => {
    root.render(what);
  });
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.unstubAllGlobals();
  });
  return page;
};
