import type { Browser } from './browser.ts';

export interface Page {
  open: (address: string) => Promise<void>;
  reload: () => Promise<void>;
  // Waits until this text is shown somewhere.
  shows: (text: string) => Promise<void>;
  // Presses the button of which the text or the name begins with this, once nothing covers it.
  press: (button: string) => Promise<void>;
  // Writes in the field with this name.
  write: (field: string, text: string) => Promise<void>;
  // The text of all that this selector finds and that is shown, once there are as many.
  texts: (selector: string, atLeast: number) => Promise<string[]>;
}

// Far longer than anything here takes. It only says what was missing, in place of a test that hangs.
const patience = 60_000;

// Looks at each frame, as what is waited for may also be a size, a place or the text of a field.
const waitFor = (expression: string): string => `new Promise((resolve) => {
  const end = performance.now() + ${patience};
  const look = () => {
    const found = ${expression};
    if (found) resolve({ found });
    else if (performance.now() > end) resolve({ shown: document.body.innerText });
    else requestAnimationFrame(look);
  };
  look();
})`;

const middleOf = (selector: string, name: string): string => `(() => {
  const one = [...document.querySelectorAll('${selector}')].find((it) =>
    [it.ariaLabel, it.innerText, it.labels?.[0]?.innerText].some((text) => text?.startsWith(${JSON.stringify(name)})));
  if (!one) return undefined;
  one.scrollIntoView({ block: 'nearest' });
  const { x, y, width, height } = one.getBoundingClientRect();
  const at = { x: x + width / 2, y: y + height / 2 };
  return one.contains(document.elementFromPoint(at.x, at.y)) ? at : undefined;
})()`;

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

const click = async (browser: Browser, selector: string, name: string): Promise<void> => {
  const at = await until<object>(browser, `"${name}"`, middleOf(selector, name));
  const mouse = { ...at, button: 'left', clickCount: 1 };
  await browser.ask('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
  await browser.ask('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse });
};

// Until the old page is gone, it would answer for the new one.
const leave = async (browser: Browser, method: string, params: object): Promise<void> => {
  await evaluate(browser, '(window.isOld = true)');
  await browser.ask(method, params);
  await until(browser, 'a new page', '!window.isOld');
};

export const openPage = (browser: Browser): Page => ({
  open: (url) => leave(browser, 'Page.navigate', { url }),
  reload: () => leave(browser, 'Page.reload', {}),
  shows: async (text) => {
    await until(browser, `"${text}"`, `document.body?.innerText.includes(${JSON.stringify(text)})`);
  },
  press: (button) => click(browser, 'button', button),
  write: async (field, text) => {
    await click(browser, 'textarea, input', field);
    await browser.ask('Input.insertText', { text });
    const isThere = `document.activeElement.value === ${JSON.stringify(text)}`;
    await until(browser, `"${text}" in its field`, isThere);
  },
  texts: async (selector, atLeast) => {
    const all = `[...document.querySelectorAll('${selector}')].map((one) => one.innerText).filter((text) => text.trim() !== '')`;
    const enough = `((all) => all.length >= ${atLeast} && all)(${all})`;
    return until<string[]>(browser, `${atLeast} of ${selector}`, enough);
  },
});
