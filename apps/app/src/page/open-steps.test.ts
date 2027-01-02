// @vitest-environment happy-dom
import { onTestFinished, expect, test } from 'vitest';

import { OpenSteps } from './open-steps.ts';

const button = (): HTMLButtonElement => {
  const made = document.createElement('button');
  document.body.append(made);
  onTestFinished(() => {
    made.remove();
  });
  return made;
};

// A fold with a button in it that is on the page.
const fold = (): HTMLElement => {
  const act = document.createElement('div');
  act.append(document.createElement('button'));
  document.body.append(act);
  onTestFinished(() => {
    act.remove();
  });
  return act;
};

// The steps of a turn that had the keyboard, and have just gone.
const left = (): OpenSteps => {
  const steps = new OpenSteps();
  const act = fold();
  const goes = steps.drawn('t1', act);
  act.querySelector('button')?.focus();
  goes();
  act.remove();
  return steps;
};

test('what comes in the same drawing has the keyboard', () => {
  const steps = left();
  const act = fold();
  steps.drawn('t1', act);
  expect(document.activeElement).toBe(act.querySelector('button'));
});

test('what has the keyboard by then keeps it', () => {
  const steps = left();
  const other = button();
  other.focus();
  steps.drawn('t1', fold());
  expect(document.activeElement).toBe(other);
});

test('what comes in a later drawing does not take it', async () => {
  const steps = left();
  await Promise.resolve();
  steps.drawn('t1', fold());
  expect(document.activeElement).toBe(document.body);
});

test('nor does what somebody has pressed meanwhile', () => {
  const steps = left();
  steps.pressed('t1', true);
  steps.drawn('t1', fold());
  expect(document.activeElement).toBe(document.body);
});
