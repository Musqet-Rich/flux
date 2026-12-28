import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Thing } from '../../test/thing.ts';
import { stayPut } from './stay-put.ts';

let grown: () => void;
beforeEach(() => {
  vi.stubGlobal('Element', Thing);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell: () => void) {
        grown = tell;
      }
      observe = vi.fn<() => void>();
      disconnect = vi.fn<() => void>();
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const start = (): {
  things: Thing[];
  box: { scrollTop: number };
  scroll: (to: number) => void;
  press: (thing: Thing | undefined) => void;
  nearStart: () => void;
} => {
  const heard = new Map<string, (event: unknown) => void>();
  const hear = (type: string, tell: (event: unknown) => void): void => {
    heard.set(type, tell);
  };
  const things: Thing[] = [];
  const box = {
    scrollTop: 0,
    clientHeight: 100,
    get scrollHeight() {
      return things.reduce((sum, { height }) => sum + height, 0);
    },
    getBoundingClientRect: () => ({ top: 0 }),
    addEventListener: hear,
  };
  things.push(...Array.from({ length: 20 }, () => new Thing(50, things, box)));
  const nearStart = vi.fn<() => void>();
  const column = { children: things, addEventListener: hear };
  stayPut(box as never, column as never, nearStart);
  return {
    things,
    box,
    nearStart,
    scroll: (to) => {
      box.scrollTop = to;
      heard.get('scroll')?.({});
    },
    press: (target) => {
      heard.get('click')?.({ target });
    },
  };
};

const grow = (things: Thing[], height: number): void => {
  for (const thing of things) thing.height = height;
  grown();
};

test('at the end it stays at the end while the last one grows', () => {
  const { things, box, scroll } = start();
  scroll(0);
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(0);
});

test('further up, what is being read stays where it is while there is more below and above', () => {
  const { things, box, scroll } = start();
  scroll(-300);
  const top = things[12]?.getBoundingClientRect().top;
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(-340);
  things.unshift(new Thing(500, things, box));
  grown();
  expect(box.scrollTop).toBe(-340);
  expect(things[13]?.getBoundingClientRect().top).toBe(top);
});

test('what is unfolded at the end stays under the finger', () => {
  const { things, box, press } = start();
  const [pressed] = things.slice(-2);
  press(pressed);
  const top = pressed?.getBoundingClientRect().top;
  grow(things.slice(-2, -1), 80);
  expect(box.scrollTop).toBe(-30);
  expect(pressed?.getBoundingClientRect().top).toBe(top);
});

test('one that is gone holds nothing', () => {
  const { things, box, scroll } = start();
  scroll(-300);
  for (const thing of things) thing.isConnected = false;
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(-300);
});

test('asks for older ones near the start only', () => {
  const { scroll, nearStart } = start();
  scroll(-100);
  expect(nearStart).not.toHaveBeenCalled();
  scroll(-750);
  expect(nearStart).toHaveBeenCalledTimes(1);
});
