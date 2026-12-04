import { expect, test } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import { useDismiss } from './useDismiss.ts';

const setup = (): { open: ReturnType<typeof ref<boolean>>; inside: HTMLElement } => {
  const root = document.createElement('div');
  const inside = document.createElement('button');
  root.append(inside);
  document.body.append(root);
  const open = ref(false);
  const scope = effectScope();
  scope.run(() => {
    useDismiss(open, ref(root));
  });
  return { open, inside };
};

const escape = 'Escape';
const tap = (target: EventTarget): void => {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
};

test('Escape or a tap outside closes; a tap inside does not; closed means no listeners', async () => {
  const { open, inside } = setup();
  tap(document.body);
  expect(open.value).toBe(false);
  // Closed, the Escape is nobody's: the session screen's Esc (stop the agent) gets it.
  const idle = new KeyboardEvent('keydown', { key: escape, cancelable: true });
  document.dispatchEvent(idle);
  expect(idle.defaultPrevented).toBe(false);
  open.value = true;
  await nextTick();
  tap(inside);
  expect(open.value).toBe(true);
  tap(document.body);
  expect(open.value).toBe(false);
  open.value = true;
  await nextTick();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
  expect(open.value).toBe(true);
  const taken = new KeyboardEvent('keydown', { key: escape, cancelable: true });
  document.dispatchEvent(taken);
  expect(open.value).toBe(false);
  // Marked consumed, so the session screen's Esc (stop the agent) lets it pass.
  expect(taken.defaultPrevented).toBe(true);
});

test('given a trigger, Escape focuses it when the focus was inside or nowhere, never elsewhere', async () => {
  const root = document.createElement('div');
  const item = document.createElement('button');
  const trigger = document.createElement('button');
  const elsewhere = document.createElement('input');
  root.append(trigger, item);
  document.body.append(root, elsewhere);
  const open = ref(false);
  const scope = effectScope();
  scope.run(() => {
    useDismiss(open, ref(root), ref(trigger));
  });
  const press = async (): Promise<void> => {
    open.value = true;
    await nextTick();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: escape, cancelable: true }));
    expect(open.value).toBe(false);
  };
  item.focus();
  await press();
  expect(document.activeElement).toBe(trigger);
  elsewhere.focus();
  await press();
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.blur();
  expect(document.activeElement).toBe(document.body);
  await press();
  expect(document.activeElement).toBe(trigger);
  // A tap outside closes without moving the focus.
  item.focus();
  open.value = true;
  await nextTick();
  tap(document.body);
  expect(open.value).toBe(false);
  expect(document.activeElement).toBe(item);
  scope.stop();
  root.remove();
  elsewhere.remove();
});
