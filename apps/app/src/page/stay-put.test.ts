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
  box: { scrollTop: number; readonly scrollHeight: number };
  scroll: (to: number) => void;
  press: (thing: Thing | undefined) => void;
  // The search led to it.
  pin: (thing: Thing | undefined) => void;
  turnWheel: () => void;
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
    getBoundingClientRect: () => ({ top: 0, bottom: 100 }),
    addEventListener: hear,
  };
  // As in `ui/ChatColumn.tsx`: the button for older ones, the messages, and what is there now.
  const names = ['older small muted', ...Array.from({ length: 18 }, () => 'item'), 'live'];
  things.push(...names.map((name) => new Thing(50, things, box, name)));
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
    pin: (target) => {
      heard.get('flux-sought')?.({ target });
    },
    turnWheel: () => {
      heard.get('wheel')?.({});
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
  things.splice(1, 0, new Thing(500, things, box));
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

test('a click beside the messages does not let go of what is read', () => {
  const { things, box, scroll, press } = start();
  scroll(-300);
  press(new Thing(0, [], box));
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(-340);
});

test('at the very top it is the first message that stays, and not the button above it', () => {
  const { things, box, scroll, nearStart } = start();
  scroll(-900);
  const [, first] = things;
  const top = first?.getBoundingClientRect().top;
  things.splice(1, 0, ...Array.from({ length: 50 }, () => new Thing(50, things, box)));
  grown();
  expect(first?.getBoundingClientRect().top).toBe(top);
  // Far from the top again, so no more are asked for.
  expect(nearStart).toHaveBeenCalledTimes(1);
});

test('a scroll that is told of late does not take what was written since for its place', () => {
  const { things, box, scroll } = start();
  scroll(-300);
  const topOf = (): number | undefined => things[12]?.getBoundingClientRect().top;
  expect(topOf()).toBe(0);
  for (const height of [90, 130, 170]) {
    grow(things.slice(-1), height);
    // More is written before the browser tells of the scroll that has just put it right.
    for (const last of things.slice(-1)) last.height += 20;
    scroll(box.scrollTop);
  }
  expect(topOf()).toBe(0);
  // The operator goes up by 40 while more is written.
  for (const last of things.slice(-1)) last.height += 20;
  scroll(box.scrollTop - 40);
  expect(topOf()).toBe(40);
});

test('what cannot be kept in its place is read where it is from then on', () => {
  const { things, box, scroll } = start();
  scroll(-20);
  grow(things.slice(-1), 10);
  expect(box.scrollTop).toBe(0);
  grow(things.slice(-1), 30);
  expect(box.scrollTop).toBe(0);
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

test('gone to the end, it stays there and what was read before is not brought back', () => {
  const { things, box, scroll } = start();
  scroll(-300);
  // The growth is told of before the scroll.
  box.scrollTop = 0;
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(0);
  scroll(0);
  grow(things.slice(-1), 130);
  expect(box.scrollTop).toBe(0);
});

test('after a page up what was read before stays in sight while those above get their real size', () => {
  const { things, scroll } = start();
  scroll(-325);
  const [first, second, before] = things.slice(10, 13) as [Thing, Thing, Thing];
  scroll(-375);
  const { top } = before.getBoundingClientRect();
  expect(top).toBe(75);
  grow([first, second], 90);
  expect(before.getBoundingClientRect().top).toBe(top);
  // From then on it is the first in sight again.
  second.height = 130;
  grown();
  expect(before.getBoundingClientRect().top).toBe(top);
});

test('to ask for older ones does not hold the button that asks', () => {
  const { things, box, scroll, press } = start();
  scroll(-850);
  const [older, first] = things;
  const top = first?.getBoundingClientRect().top;
  press(older);
  things.splice(1, 0, new Thing(500, things, box));
  grown();
  expect(first?.getBoundingClientRect().top).toBe(top);
});

test.each([-325, -225])('at %i what is not shown is not taken for what is read', (place) => {
  for (let hidden = 1; hidden < 20; hidden += 1) {
    const { things, scroll } = start();
    grow(things.slice(hidden, hidden + 1), 0);
    scroll(place);
    grown();
    const shown = things.filter(({ height }) => height > 0);
    const at = shown.findIndex((one) => one.getBoundingClientRect().top > 0);
    const [cut, first, second] = shown.slice(at - 1) as [Thing, Thing, Thing];
    const { top } = first.getBoundingClientRect();
    // One grows out of sight, and one below what is read.
    cut.height += 30;
    first.height += 40;
    grown();
    expect(first.getBoundingClientRect().top).toBe(top);
    expect(second.getBoundingClientRect().top).toBe(top + 90);
  }
});

test('one that is empty from now on holds nothing', () => {
  const { things, box, scroll } = start();
  scroll(-325);
  // It is the one below the one that is cut.
  grow(things.slice(12, 13), 0);
  expect(box.scrollTop).toBe(-325);
});

test('a message at the top that gets its real size grows upwards', () => {
  const { things, scroll } = start();
  const [cut, empty, below] = things.slice(11, 14) as [Thing, Thing, Thing];
  grow([empty], 0);
  scroll(-275);
  expect(cut.getBoundingClientRect().bottom).toBe(25);
  const { top } = below.getBoundingClientRect();
  grow([cut], 400);
  expect(below.getBoundingClientRect().top).toBe(top);
});

test('what is being written grows downwards, also when its start is out of sight', () => {
  const { things, box, scroll } = start();
  grow(things.slice(-1), 400);
  scroll(-200);
  const last = things.at(-1);
  const top = last?.getBoundingClientRect().top;
  grow(things.slice(-1), 480);
  expect(last?.getBoundingClientRect().top).toBe(top);
  expect(box.scrollTop).toBe(-280);
});

test('roundings of the browser do not add up', () => {
  const { things, box, scroll } = start();
  scroll(-300);
  let real = box.scrollTop;
  Object.defineProperty(box, 'scrollTop', {
    get: () => real,
    set: (to: number) => {
      real = Math.round(to);
    },
  });
  const [read] = things.slice(13) as [Thing];
  const { top } = read.getBoundingClientRect();
  for (let line = 1; line <= 60; line += 1) grow(things.slice(-1), 50 + line * 20.4);
  expect(Math.abs(read.getBoundingClientRect().top - top)).toBeLessThan(1);
});

test('the oldest message stays in sight from its start when it gets its real size', () => {
  const { things, box, scroll } = start();
  things.shift();
  scroll(100 - 19 * 50);
  const [oldest] = things as [Thing];
  expect(oldest.getBoundingClientRect().top).toBe(0);
  grow([oldest], 300);
  expect(oldest.getBoundingClientRect().top).toBe(0);
  expect(box.scrollTop).toBe(-1100);
});

test('after a page up in a long message that message stays while those above get their real size', () => {
  const { things, scroll } = start();
  const [first, second, long] = things.slice(9, 12) as [Thing, Thing, Thing];
  grow([long], 300);
  // The last 50 of it are in sight, and then its first 70, at the bottom of the box.
  scroll(-350);
  scroll(-630);
  const { top } = long.getBoundingClientRect();
  expect(top).toBe(30);
  grow([first, second], 200);
  expect(long.getBoundingClientRect().top).toBe(top);
});

test('the first page up from the end skips nothing either', () => {
  const { things, scroll } = start();
  const [first, second, before] = things.slice(16, 19) as [Thing, Thing, Thing];
  scroll(-60);
  const { top } = before.getBoundingClientRect();
  expect(top).toBe(60);
  grow([first, second], 200);
  expect(before.getBoundingClientRect().top).toBe(top);
});

test('two pages up, with nothing between them that grows, skip nothing', () => {
  const { things, scroll } = start();
  scroll(-300);
  scroll(-380);
  scroll(-460);
  // At the bottom of the box, and in sight before the last page up.
  const [first, second, before] = things.slice(8, 11) as [Thing, Thing, Thing];
  const { top } = before.getBoundingClientRect();
  expect(top).toBe(60);
  grow([first, second], 200);
  expect(before.getBoundingClientRect().top).toBe(top);
});

test('on the way up a message is held, and not what comes after the last one', () => {
  const { things, box, scroll } = start();
  scroll(-20);
  const [read] = things.slice(-3) as [Thing];
  const { top } = read.getBoundingClientRect();
  // One more is written, above what is there now.
  things.splice(-1, 0, new Thing(70, things, box));
  grown();
  expect(read.getBoundingClientRect().top).toBe(top);
});

test('after a jump far up what was read before holds nothing any more', () => {
  const { things, scroll } = start();
  scroll(-125);
  scroll(-525);
  const [cut, first, below] = things.slice(7, 10) as [Thing, Thing, Thing];
  expect(cut.getBoundingClientRect().bottom).toBe(25);
  // Out of sight, but above what was read before.
  below.height = 300;
  grown();
  expect(first.getBoundingClientRect().top).toBe(25);
});

// A browser may stop one pixel short, see `chat/scroll-place.ts`.
test.each([-850, -849])(
  'a page up to the very start, at %i, shows the oldest message from its start',
  (end) => {
    const { things, scroll } = start();
    things.shift();
    scroll(-820);
    scroll(end);
    const [oldest] = things as [Thing];
    const { top } = oldest.getBoundingClientRect();
    grow([oldest], 300);
    expect(oldest.getBoundingClientRect().top).toBe(top);
  },
);

test('small steps up ask for older ones as well', () => {
  const { scroll, nearStart } = start();
  scroll(-680);
  scroll(-690);
  expect(nearStart).not.toHaveBeenCalled();
  scroll(-710);
  expect(nearStart).toHaveBeenCalledTimes(1);
});

test('a message that the search led to stays, whatever grows, until the operator scrolls', () => {
  const { things, scroll, pin, turnWheel } = start();
  scroll(0);
  const [above, found, below, lower] = things.slice(3, 7) as [Thing, Thing, Thing, Thing];
  scroll(-700);
  pin(found);
  const { top } = found.getBoundingClientRect();
  // The browser tells of the scroll only after some have their real size.
  below.height = 300;
  scroll(-700);
  expect(found.getBoundingClientRect().top).toBe(top);
  grow([above, lower], 200);
  expect(found.getBoundingClientRect().top).toBe(top);
  turnWheel();
  scroll(-400);
  grow([found], 90);
  expect(found.getBoundingClientRect().top).not.toBe(top);
});

test('scrolled out of sight in any way, it holds nothing any more', () => {
  const { things, box, scroll, pin } = start();
  scroll(-700);
  pin(things[4]);
  scroll(0);
  grow(things.slice(-1), 90);
  expect(box.scrollTop).toBe(0);
});

test('the browser that goes down with the start does not take a pinned message along', () => {
  const { things, box, scroll, pin } = start();
  grow(things.slice(0, 10), 200);
  const found = things[5] as Thing;
  scroll(-1750);
  pin(found);
  const { top } = found.getBoundingClientRect();
  // Those above get their real size, and the box cannot be scrolled up so far any more.
  for (const one of things.slice(0, 5)) one.height = 60;
  scroll(-(box.scrollHeight - 100));
  expect(found.getBoundingClientRect().top).toBe(top);
});
