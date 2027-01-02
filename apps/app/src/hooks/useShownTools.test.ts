// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { act, createElement, useState } from 'react';
import { expect, test } from 'vitest';

import { mount } from '../../test/mount.ts';
import { openStepsContext } from '../page/open-steps-context.ts';
import { OpenSteps } from '../page/open-steps.ts';
import { useShownTools } from './useShownTools.ts';

const said = Array.from({ length: 140 }, (_, at) => ({
  id: `n${String(at)}`,
  name: 'Bash',
  title: 'ls',
  state: 'done' as const,
}));

// Draws itself again when it is pressed, with nothing else changed.
const Count = (): ReactElement => {
  const [, setDrawn] = useState(0);
  const { tools } = useShownTools('t1', said);
  const onClick = (): void => {
    setDrawn((drawn) => drawn + 1);
  };
  return createElement('button', { type: 'button', onClick }, tools.length);
};

test('what was shown stays when it is drawn again after the open one was closed', () => {
  const steps = new OpenSteps();
  steps.pressed('t1 n129', true);
  const { Provider } = openStepsContext;
  const page = mount(createElement(Provider, { value: steps }, createElement(Count)));
  expect(page.textContent).toBe('130');
  steps.pressed('t1 n129', false);
  act(() => {
    page.querySelector('button')?.click();
  });
  expect(page.textContent).toBe('130');
});
