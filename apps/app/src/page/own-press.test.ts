// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest';

import { ownPress } from './own-press.ts';

interface How {
  x?: number;
  // In milliseconds, of the clock of the browser.
  at?: number;
  isPrimary?: boolean;
  pointerId?: number;
  pointerType?: string;
  button?: number;
}

// As the browser says it itself.
const say = (target: Element, type: string, { at = 0, x = 50, ...more }: How = {}): MouseEvent => {
  const how = { bubbles: true, cancelable: true, isPrimary: true, clientX: x, clientY: 50 };
  const event = new PointerEvent(type, { ...how, ...more });
  Object.defineProperties(event, { isTrusted: { value: true }, timeStamp: { value: at } });
  target.dispatchEvent(event);
  return event;
};

interface World {
  button: HTMLButtonElement;
  row: Element;
  // Another button in the chat, and what is in none.
  other: HTMLButtonElement;
  beside: Element;
  pressed: () => void;
  otherPressed: () => void;
  // The chat moves everything in it, as far as this.
  moves: (y: number) => void;
  stop: () => void;
}

const start = (): World => {
  document.body.innerHTML =
    '<main><div>May it write? <button>Allow</button></div><div><button>Settle</button></div><p>said</p></main>';
  const [button, other] = document.querySelectorAll('button');
  const [column, row, beside] = ['main', 'div', 'p'].map((one) => document.querySelector(one));
  if (!button || !other || !column || !row || !beside) throw new TypeError('no page');
  const [pressed, otherPressed] = [vi.fn<() => void>(), vi.fn<() => void>()];
  button.addEventListener('click', pressed);
  other.addEventListener('click', otherPressed);
  const moves = (y: number): void => {
    button.getBoundingClientRect = () => new DOMRect(0, y, 100, 30);
  };
  moves(40);
  const stop = ownPress(column);
  onTestFinished(stop);
  return { button, row, other, beside, pressed, otherPressed, moves, stop };
};

// A finger goes down on the button and is up again, and the click goes to what is there by then.
const tap = ({ button, moves }: World, onto: Element, how: How = {}): MouseEvent => {
  const { x = 50, at = 80 } = how;
  say(button, 'pointerdown');
  if (onto !== button) moves(120);
  say(button, 'pointerup', { x, at });
  return say(onto, 'click', { x, at: at + 20 });
};

test('a button that moved away under the finger is pressed, once', () => {
  const world = start();
  tap(world, world.beside);
  expect(world.pressed).toHaveBeenCalledTimes(1);
  say(world.beside, 'click', { at: 120 });
  expect(world.pressed).toHaveBeenCalledTimes(1);
});

test('and what came in its place is not', () => {
  const world = start();
  const click = tap(world, world.other);
  expect(world.pressed).toHaveBeenCalledTimes(1);
  expect(world.otherPressed).not.toHaveBeenCalled();
  expect(click.defaultPrevented).toBe(true);
});

test('a button that stayed is pressed once, by the browser', () => {
  const world = start();
  const click = tap(world, world.button);
  expect(world.pressed).toHaveBeenCalledTimes(1);
  expect(click.defaultPrevented).toBe(false);
});

test.each(['pointercancel', 'contextmenu', 'wheel', 'keydown'])(
  'after %s the click is not taken for its press',
  (type) => {
    const world = start();
    say(world.button, 'pointerdown');
    world.moves(120);
    say(world.beside, type);
    say(world.button, 'pointerup', { at: 80 });
    say(world.beside, 'click', { at: 100 });
    expect(world.pressed).not.toHaveBeenCalled();
  },
);

test.each([
  ['moved on, as to scroll or to select', { x: 61 }],
  ['rested for a long press', { at: 501 }],
])('a finger that %s presses nothing', (_, how) => {
  const world = start();
  tap(world, world.beside, how);
  expect(world.pressed).not.toHaveBeenCalled();
});

const changes: [string, (world: World) => void][] = [
  [
    'is off',
    ({ button }) => {
      button.disabled = true;
    },
  ],
  [
    'is called off',
    ({ button }) => {
      button.setAttribute('aria-disabled', 'true');
    },
  ],
  [
    'is gone',
    ({ button }) => {
      button.remove();
    },
  ],
  [
    'says something else',
    ({ button }) => {
      button.textContent = 'Stop';
    },
  ],
  [
    'is called something else',
    ({ button }) => {
      button.setAttribute('aria-label', 'Allow always');
    },
  ],
  [
    'is on a screen that was left',
    ({ row }) => {
      row.setAttribute('inert', '');
    },
  ],
  [
    'answers another question',
    ({ row }) => {
      row.prepend('Something else. ');
    },
  ],
];

test.each(changes)('a button that %s by now is not pressed', (_, change) => {
  const world = start();
  say(world.button, 'pointerdown');
  say(world.button, 'pointerup', { at: 80 });
  world.moves(120);
  change(world);
  const click = say(world.beside, 'click', { at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
  expect(click.defaultPrevented).toBe(false);
});

test('a finger that slides off the button calls the press off, also if the chat moves', () => {
  const world = start();
  say(world.button, 'pointerdown', { x: 95 });
  world.moves(120);
  say(world.button, 'pointerup', { x: 103, at: 80 });
  say(world.beside, 'click', { x: 103, at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
});

test('a button that did not move is not pressed, as under a window that came up', () => {
  const world = start();
  say(world.button, 'pointerdown');
  say(world.button, 'pointerup', { at: 80 });
  const click = say(world.other, 'click', { at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
  expect(world.otherPressed).toHaveBeenCalledTimes(1);
  expect(click.defaultPrevented).toBe(false);
});

test.each([
  ['the same', 'turn 1', 1],
  ['something else', 'turn 2', 0],
])('one that says itself what it does, and that is %s, needs no words', (_, now, times) => {
  const world = start();
  world.button.dataset['press'] = 'turn 1';
  say(world.button, 'pointerdown');
  say(world.button, 'pointerup', { at: 80 });
  world.moves(120);
  world.row.prepend('Something else. ');
  world.button.dataset['press'] = now;
  say(world.beside, 'click', { at: 100 });
  expect(world.pressed).toHaveBeenCalledTimes(times);
});

test('a finger beside the chat ends the press before', () => {
  const world = start();
  say(world.button, 'pointerdown');
  say(world.button, 'pointerup', { at: 80 });
  world.moves(120);
  say(document.body, 'pointerdown', { at: 150 });
  say(document.body, 'pointerup', { at: 200 });
  say(document.body, 'click', { at: 210 });
  expect(world.pressed).not.toHaveBeenCalled();
});

test('another finger that is lifted does not end the press of the first', () => {
  const world = start();
  say(world.button, 'pointerdown', { pointerId: 1 });
  world.moves(120);
  say(world.beside, 'pointerup', { pointerId: 2, at: 60 });
  say(world.beside, 'click', { at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
});

test('a button that was off when the finger went down is not pressed', () => {
  const world = start();
  world.button.setAttribute('aria-disabled', 'true');
  say(world.button, 'pointerdown');
  world.button.removeAttribute('aria-disabled');
  world.moves(120);
  say(world.button, 'pointerup', { at: 80 });
  say(world.beside, 'click', { at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
});

test.each([{ isPrimary: false }, { button: 2 }])('neither a second finger nor %o counts', (how) => {
  const world = start();
  say(world.button, 'pointerdown', how);
  world.moves(120);
  say(world.button, 'pointerup', { at: 80 });
  say(world.beside, 'click', { at: 100 });
  expect(world.pressed).not.toHaveBeenCalled();
});

test('without a finger a click stays where it is, as from a keyboard or a screen reader', () => {
  const world = start();
  say(world.other, 'click');
  expect(world.otherPressed).toHaveBeenCalledTimes(1);
  // One that is late has nothing to do with the finger that was there before.
  say(world.button, 'pointerdown');
  world.moves(120);
  say(world.button, 'pointerup', { at: 80 });
  say(world.other, 'click', { at: 381 });
  expect(world.otherPressed).toHaveBeenCalledTimes(2);
  expect(world.pressed).not.toHaveBeenCalled();
});

test('a click that the page makes itself stays where it is', () => {
  const world = start();
  say(world.button, 'pointerdown');
  world.moves(120);
  say(world.button, 'pointerup', { at: 80 });
  world.other.click();
  expect(world.otherPressed).toHaveBeenCalledTimes(1);
  expect(world.pressed).not.toHaveBeenCalled();
});

test('it is over with the chat', () => {
  const world = start();
  world.stop();
  tap(world, world.beside);
  expect(world.pressed).not.toHaveBeenCalled();
});

test.each([
  ['mouse', 3, 1],
  ['mouse', 6, 0],
  ['touch', 6, 1],
  ['pen', 6, 1],
  ['touch', 12, 0],
])('code is pressed as a button is, by a %s that moved %i px: %i', (pointerType, way, times) => {
  const world = start();
  const code = document.createElement('code');
  code.setAttribute('role', 'button');
  code.dataset['code'] = '';
  code.getBoundingClientRect = () => new DOMRect(0, 40, 100, 30);
  world.row.append(code);
  const pressed = vi.fn<() => void>();
  code.addEventListener('click', pressed);
  say(code, 'pointerdown', { pointerType });
  code.getBoundingClientRect = () => new DOMRect(0, 120, 100, 30);
  say(code, 'pointerup', { at: 80, x: 50 + way });
  say(world.beside, 'click', { at: 100 });
  expect(pressed).toHaveBeenCalledTimes(times);
});
