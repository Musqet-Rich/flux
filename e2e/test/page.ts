import assert from 'node:assert/strict';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { Browser } from './browser.ts';
import type { Said } from './talk.ts';

export interface Page {
  open: (address: string) => Promise<void>;
  reload: () => Promise<void>;
  // Waits until this text is shown somewhere.
  shows: (text: string) => Promise<void>;
  // Waits until something that this selector finds says this and stands where it can be read.
  sees: (selector: string, text: string) => Promise<void>;
  // Waits until something is found by this selector, and scrolls to it until it stays in sight.
  reach: (selector: string) => Promise<void>;
  // Waits until it is shown nowhere.
  hides: (text: string) => Promise<void>;
  // Waits until nothing is found by this selector.
  lacks: (selector: string) => Promise<void>;
  // Presses the button with this text or name, or else one that begins with it, once it can be used,
  // stands still and nothing covers it.
  press: (button: string) => Promise<void>;
  // How far down this button stands, in pixels.
  topOf: (button: string) => Promise<number>;
  // Presses the first, and then where the other one is while the screens still slide.
  slip: (button: string, onto: string) => Promise<void>;
  // The same as `press` for a button that answers a question: it counts only once that could be read.
  decide: (button: string) => Promise<void>;
  // Waits until the keyboard is at what has this text or name, or one that begins with it.
  isAt: (control: string) => Promise<void>;
  // Writes in the field with this name, in place of what is there.
  write: (field: string, text: string) => Promise<void>;
  // Picks what begins with this in the list with this name, as soon as it is there.
  choose: (list: string, option: string) => Promise<void>;
  // Opens the menu whose button begins with this, if it is closed, and presses the line that begins with that.
  pick: (menu: string, line: string) => Promise<void>;
  // Closes it again, if it is open: with its own button, or on a phone with the one in it.
  shut: (menu: string) => Promise<void>;
  // Gives this file to the field that asks for one once this button is pressed.
  give: (button: string, path: string) => Promise<void>;
  // Presses this button, and gives what this device then has of the file with this name.
  download: (button: string, name: string) => Promise<string>;
  // The text of all that this selector finds and that is shown, once there are as many. Also of what is so
  // far out of sight in a chat that the browser does not draw it.
  texts: (selector: string, atLeast: number) => Promise<string[]>;
}

// Far longer than anything here takes. It only says what was missing, in place of a test that hangs.
const patience = 60_000;

// Looks at each frame, as what is waited for may also be a size, a place or the text of a field.
const waitFor = (expression: string): string => `new Promise((resolve) => {
  const end = performance.now() + ${patience};
  // Where a button stood at an earlier press says nothing of now.
  window.stoodAt = undefined;
  const look = () => {
    const found = ${expression};
    if (found) resolve({ found });
    else if (performance.now() > end) resolve({ shown: document.body.innerText });
    else requestAnimationFrame(look);
  };
  look();
})`;

// Those that are called just this, also while they cannot be used, and only without one those that
// begin with it: "Send" is not "Send now".
const named = (selector: string, name: string): string => `((name) => {
  const textsOf = (it) => [it.ariaLabel, it.innerText, it.labels?.[0]?.innerText].map((text) => text?.trim().replace(/\\s+/g, ' '));
  const all = [...document.querySelectorAll('${selector}')].filter((it) => it.checkVisibility());
  const exact = all.filter((it) => textsOf(it).includes(name));
  return exact.length > 0 ? exact : all.filter((it) => textsOf(it).some((text) => text?.startsWith(name)));
})(${JSON.stringify(name)})`;

// Of the first that nothing covers and that can be used: behind a window can be another with that
// name. It has to stand still, as a screen that slides in would be pressed beside it.
const middleOf = (selector: string, name: string): string => `(() => {
  for (const one of ${named(selector, name)}) {
    if (one.disabled || one.ariaDisabled === 'true') continue;
    one.scrollIntoView({ block: 'nearest' });
    const { x, y, width, height } = one.getBoundingClientRect();
    const at = { x: x + width / 2, y: y + height / 2 };
    if (!one.contains(document.elementFromPoint(at.x, at.y))) continue;
    const before = window.stoodAt;
    window.stoodAt = { one, ...at };
    return before?.one === one && before.x === at.x && before.y === at.y ? at : undefined;
  }
})()`;

// Longer than the half second for which the app takes no answer to what has just come up
// (`settled-tap.ts` in the app).
const read = 600;

const settled = (selector: string, name: string): string => `(() => {
  const at = ${middleOf(selector, name)};
  window.readSince = at && (window.readSince ?? performance.now());
  return at && performance.now() - window.readSince > ${read} ? at : undefined;
})()`;

const choice = (list: string, option: string): string => `(() => {
  const [one] = ${named('select', list)};
  const at = one?.disabled ? -1 : [...(one?.options ?? [])].findIndex(({ text }) => text.startsWith(${JSON.stringify(option)}));
  if (at === -1) return false;
  one.selectedIndex = at;
  one.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`;

const isOpen = (menu: string): string => `${named('button', menu)}[0]?.ariaExpanded === 'true'`;

const isLeft = (error: unknown): boolean =>
  error instanceof Error && /navigated|context/iu.test(error.message);

// Runs this in the page and waits for what it promises.
const evaluate = async <T>({ ask }: Browser, expression: string): Promise<T> => {
  const { result, exceptionDetails } = await ask('Runtime.evaluate', {
    expression: `Promise.resolve(${expression}).then(JSON.stringify)`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails) throw new TypeError(JSON.stringify(exceptionDetails));
  return JSON.parse(result?.value ?? '{}') as T;
};

interface Looked<T> {
  found?: T;
  shown?: string;
}

// What this expression gives in the page, as soon as that is something.
const until = async <T>(browser: Browser, what: string, expression: string): Promise<T> => {
  let looked: Looked<T>;
  try {
    looked = await evaluate<Looked<T>>(browser, waitFor(expression));
  } catch (error) {
    // The page was left meanwhile, so it is the next one that has to show it.
    if (isLeft(error)) return until(browser, what, expression);
    throw error;
  }
  if (looked.found !== undefined) return looked.found;
  throw new TypeError(`never there: ${what}. The page shows:\n${looked.shown}`);
};

type Finger = 'start' | 'end' | 'cancel';

// A finger or the mouse, whichever this size is used with. A mouse button that is let go elsewhere
// presses nothing, which is how a person takes a press back.
const pointer = async (
  { ask, isTouched }: Browser,
  does: Finger,
  at: object = {},
): Promise<void> => {
  if (isTouched) {
    const type = { start: 'touchStart', end: 'touchEnd', cancel: 'touchCancel' }[does];
    await ask('Input.dispatchTouchEvent', { type, touchPoints: does === 'start' ? [at] : [] });
    return;
  }
  const type = does === 'start' ? 'mousePressed' : 'mouseReleased';
  const place = does === 'cancel' ? { x: 0, y: 0 } : at;
  await ask('Input.dispatchMouseEvent', { type, ...place, button: 'left', clickCount: 1 });
};

const pressAt = async (browser: Browser, at: object): Promise<void> => {
  await pointer(browser, 'start', at);
  await pointer(browser, 'end', at);
};

// Where to press, and from then on what is pressed.
const aim = (selector: string, name: string, heard: string): string => `(() => {
  const at = ${middleOf(selector, name)};
  if (!at) return undefined;
  const one = window.stoodAt.one;
  Object.assign(window, { aimedAt: one, touched: undefined, isMissed: false });
  document.addEventListener('click', ({ target }) => (window.isMissed = !one.contains(target)), { capture: true, once: true });
  document.addEventListener('${heard}', ({ target, timeStamp }) => (window.touched = { target, timeStamp }), { capture: true, once: true });
  return at;
})()`;

// A button that a person misses more often than this cannot be used.
const tries = 5;
// In milliseconds. Half a second is a long press, which a busy machine must not make of a tap.
const isTap = 400;

// What moves between the two halves of a click of the mouse gets no click, and neither does what is there
// then. A page that was left by it was not missed.
const isMissed = async (browser: Browser): Promise<boolean> => {
  try {
    return !browser.isTouched && (await evaluate<boolean>(browser, 'window.isMissed === true'));
  } catch (error) {
    if (isLeft(error)) return false;
    throw error;
  }
};

// As a person does: what moved away before the finger or the mouse came down is not pressed but looked
// for again. Once it is pressed, the press has to count, whatever moves.
const click = async (
  browser: Browser,
  selector: string,
  name: string,
  left = tries,
): Promise<void> => {
  if (left === 0)
    throw new TypeError(`"${name}" was missed, or held too long, ${String(tries)} times`);
  const heard = browser.isTouched ? 'touchstart' : 'mousedown';
  const at = await until<object>(browser, `"${name}"`, aim(selector, name, heard));
  await pointer(browser, 'start', at);
  const touched = `window.touched && {
    isIt: window.aimedAt.contains(window.touched.target) && performance.now() - window.touched.timeStamp < ${isTap},
  }`;
  const { isIt } = await until<{ isIt: boolean }>(browser, 'the press', touched);
  await pointer(browser, isIt ? 'end' : 'cancel', at);
  if (isIt && !(await isMissed(browser))) return;
  // A person would have noticed.
  if (!browser.isTouched)
    browser.note(
      `"${name}" moved away under the mouse, or was held too long, and is pressed again`,
    );
  await click(browser, selector, name, left - 1);
};

// Half of the way, for as long as it takes to look and to press.
const holdSlide = `(() => {
  const all = document.querySelector('.screens').getAnimations();
  for (const one of all) {
    one.pause();
    one.currentTime = 110;
  }
  return all.length > 0;
})()`;
const slideOn = `document.querySelector('.screens').getAnimations().forEach((one) => one.play())`;

const slip = async (browser: Browser, button: string, onto: string): Promise<void> => {
  await click(browser, 'button', button);
  await until(browser, 'screens that slide', holdSlide);
  const place = `(() => {
    const { x, y, width, height } = ${named('button', onto)}[0].getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`;
  await pressAt(browser, await until<object>(browser, `"${onto}"`, place));
  await evaluate(browser, slideOn);
};

// Presses this button, and gives what the browser says of it. The press has to be in time too: a
// browser that never takes it says nothing. Else the page tells how far it came.
const answerTo = async (
  browser: Browser,
  button: string,
  { answer, what }: { answer: Promise<Said>; what: string },
): Promise<Said> => {
  const pressed = async (): Promise<Said> => {
    await click(browser, 'button', button);
    return answer;
  };
  const said = await Promise.race([pressed(), sleep(patience, undefined, { ref: false })]);
  if (said) return said;
  const shown = await evaluate<string>(browser, 'document.body.innerText');
  throw new TypeError(`never ${what}. The page shows:\n${shown}`);
};

const give = async (browser: Browser, button: string, path: string): Promise<void> => {
  const { ask, hears } = browser;
  await ask('Page.enable');
  await ask('Page.setInterceptFileChooserDialog', { enabled: true });
  const answer = hears('Page.fileChooserOpened', () => true);
  const what = `asked for a file by "${button}"`;
  const { backendNodeId } = await answerTo(browser, button, { answer, what });
  assert.ok(backendNodeId !== undefined, 'no field asked for a file');
  await ask('DOM.setFileInputFiles', { files: [path], backendNodeId });
};

const download = async (browser: Browser, button: string, name: string): Promise<string> => {
  const answer = browser.hears('Browser.downloadProgress', ({ state }) => state === 'completed');
  // What the page says tells how far it came: not pressed, on its way, or given to the browser.
  await answerTo(browser, button, { answer, what: `downloaded: ${name}` });
  const path = join(browser.downloads, name);
  const text = await readFile(path, 'utf8');
  // Or the next one would get another name.
  await rm(path);
  return text;
};

// Until the old page is gone, it would answer for the new one.
const leave = async (browser: Browser, method: string, params: object): Promise<void> => {
  await evaluate(browser, '(window.isOld = true)');
  await browser.ask(method, params);
  await until(browser, 'a new page', '!window.isOld');
};

type Waits = Pick<Page, 'shows' | 'sees' | 'hides' | 'lacks' | 'isAt'>;

const waits = (browser: Browser): Waits => ({
  shows: async (text) => {
    await until(browser, `"${text}"`, `document.body?.innerText.includes(${JSON.stringify(text)})`);
  },
  sees: async (selector, text) => {
    const isSeen = `[...document.querySelectorAll('${selector}')].some((one) => {
      const { top, bottom, x, y, width, height } = one.getBoundingClientRect();
      return one.innerText.includes(${JSON.stringify(text)}) && top >= 0 && bottom <= innerHeight &&
        one.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })`;
    await until(browser, `"${text}" in view`, isSeen);
  },
  hides: async (text) => {
    const isGone = `!document.body?.innerText.includes(${JSON.stringify(text)})`;
    await until(browser, `a page without "${text}"`, isGone);
  },
  lacks: async (selector) => {
    const isGone = `!document.querySelector(${JSON.stringify(selector)})`;
    await until(browser, `a page without ${selector}`, isGone);
  },
  isAt: async (control) => {
    const isThere = `${named('button, a, input, textarea, h2, [tabindex]', control)}.includes(document.activeElement)`;
    const isAt = `document.activeElement.outerHTML.slice(0, 200)`;
    await until(browser, `the keyboard at "${control}"`, isThere).catch(async (error: unknown) => {
      throw new TypeError(`it is at ${await evaluate<string>(browser, isAt)}`, { cause: error });
    });
  },
});

const menus = (browser: Browser): Pick<Page, 'pick' | 'shut'> => ({
  pick: async (menu, line) => {
    if (!(await evaluate<boolean>(browser, isOpen(menu)))) await click(browser, 'button', menu);
    await click(browser, '.new-menu label', line);
  },
  shut: async (menu) => {
    if (!(await evaluate<boolean>(browser, isOpen(menu)))) return;
    await click(browser, 'button', browser.isTouched ? 'Done' : menu);
    await until(browser, `"${menu}" closed`, `!(${isOpen(menu)})`);
  },
});

// What is far out of sight is not drawn, and has no text then. It is, for this look.
const textsOf = (selector: string, atLeast: number): string => `((drawn) => {
  drawn.replaceSync('.item { content-visibility: visible !important }');
  document.adoptedStyleSheets.push(drawn);
  const all = [...document.querySelectorAll('${selector}')].map((one) => one.innerText).filter((text) => text.trim() !== '');
  document.adoptedStyleSheets.pop();
  return all.length >= ${atLeast} && all;
})(new CSSStyleSheet())`;

export const openPage = (browser: Browser): Page => ({
  ...waits(browser),
  ...menus(browser),
  open: (url) => leave(browser, 'Page.navigate', { url }),
  reload: () => leave(browser, 'Page.reload', {}),
  reach: async (selector) => {
    // What was out of sight gets its real size only now, and may push it away again.
    const isReached = `[...document.querySelectorAll('${selector}')].slice(0, 1).map((one) => {
      const { top } = one.getBoundingClientRect();
      const isStill = window.stoodAt === top;
      window.stoodAt = top;
      one.scrollIntoView({ block: 'center' });
      return isStill && one.getBoundingClientRect().top === top;
    })[0]`;
    await until(browser, selector, isReached);
  },
  press: (button) => click(browser, 'button', button),
  topOf: async (button) => {
    const top = `${named('button', button)}.map((one) => ({ top: one.getBoundingClientRect().top }))[0]`;
    return (await until<{ top: number }>(browser, `"${button}"`, top)).top;
  },
  slip: (button, onto) => slip(browser, button, onto),
  decide: async (button) => {
    await evaluate(browser, '(window.readSince = undefined)');
    const at = await until<object>(browser, `"${button}"`, settled('button', button));
    await pressAt(browser, at);
  },
  choose: async (list, option) => {
    await until(browser, `"${option}" in "${list}"`, choice(list, option));
  },
  give: (button, path) => give(browser, button, path),
  download: (button, name) => download(browser, button, name),
  write: async (field, text) => {
    await click(browser, 'textarea, input', field);
    // What stands there already goes.
    await evaluate(browser, '(document.activeElement.select(), true)');
    await browser.ask('Input.insertText', { text });
    const isThere = `document.activeElement.value === ${JSON.stringify(text)}`;
    await until(browser, `"${text}" in its field`, isThere);
  },
  texts: (selector, atLeast) =>
    until<string[]>(browser, `${atLeast} of ${selector}`, textsOf(selector, atLeast)),
});
