import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from './browser.ts';
import { faintIcons } from './faint-icons.ts';

// Where pictures of the screens go, if somebody wants to look at them.
const pictures = process.env['FLUX_PICTURES'];

// What is wrong with the screen as it is drawn now, each in one line.
const wrongs = `(() => {
  const named = (one) => one.tagName.toLowerCase() + '.' + one.className + ' "' + one.innerText.slice(0, 60) + '"';
  const isIn = ({ left, right, top, bottom }) => right > 0 && left < innerWidth && bottom > 0 && top < innerHeight;
  const seen = [...document.body.querySelectorAll('*')].filter((one) => one.checkVisibility() && isIn(one.getBoundingClientRect()));
  const styleOf = (one) => getComputedStyle(one);
  const scrolls = (one) => one !== null && (/auto|scroll/.test(styleOf(one).overflowX) || scrolls(one.parentElement));
  const hasWords = (one) => [...one.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim() !== '');
  const isCut = (one) => /hidden|clip/.test(styleOf(one).overflowX) &&
    (one.scrollWidth > one.clientWidth + 1 || one.scrollHeight > one.clientHeight + 1);
  // The whole of it can be had by a press, or is said in another way. A name around it, as of the whole
  // conversation, says nothing of its text.
  const isElsewhere = (one) => one.ariaLabel !== null || one.closest('button, a, summary, [title], .unseen') !== null;
  // The line below the title of a session ends where there is no more room, as the name of a repo or a box
  // can be of any length. Both stand in full in the details. How the session stands comes first, and has
  // to be read whole. The line itself has to end on the screen.
  const isShortened = (one) => {
    const line = one.closest('output.chip');
    if (line === null) return false;
    const first = document.createRange();
    first.selectNodeContents(line.firstChild);
    const { right } = line.getBoundingClientRect();
    return right <= innerWidth + 1 && first.getBoundingClientRect().right <= right;
  };
  return [
    ...(document.documentElement.scrollWidth > innerWidth ? ['the page is wider than the screen'] : []),
    ...seen.filter((one) => hasWords(one) && one.getBoundingClientRect().right > innerWidth + 1 && !scrolls(one.parentElement) && !isShortened(one))
      .map((one) => 'over the edge: ' + named(one)),
    ...seen.filter((one) => hasWords(one) && isCut(one) && !isElsewhere(one) && !isShortened(one)).map((one) => 'cut off: ' + named(one)),
  ];
})()`;

// The screens of a phone stand still, or all in the one that slides in is over the edge. Then two pictures
// drawn, so that what has just changed is seen.
const drawn = `(async () => {
  const slides = document.querySelector('.screens')?.getAnimations() ?? [];
  await Promise.allSettled(slides.map(({ finished }) => finished));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return [];
})()`;

const used = new Set([
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'radio',
  'switch',
  'tab',
  'textbox',
]);

// As a screen reader has it, from the browser itself.
const nameless = async ({ ask }: Browser): Promise<string[]> => {
  const { nodes = [] } = await ask('Accessibility.getFullAXTree');
  return nodes
    .filter(({ ignored, role }) => !ignored && used.has(role?.value ?? ''))
    .filter(({ name }) => (name?.value ?? '').trim() === '')
    .map(({ role }) => `without a name: a ${role?.value}`);
};

// What this gives in the page, a list of texts.
const listOf = async ({ ask }: Browser, expression: string): Promise<string[]> => {
  const { result } = await ask('Runtime.evaluate', {
    expression: `Promise.resolve(${expression}).then(JSON.stringify)`,
    awaitPromise: true,
    returnByValue: true,
  });
  return JSON.parse(result?.value ?? '["it could not be looked at"]') as string[];
};

const reach = `(() => {
  const within = document.querySelector('dialog:modal') ?? document.body;
  const used = [...within.querySelectorAll('button, a[href], input, select, textarea')];
  window.toReach = new Set(used.filter((one) => one.checkVisibility() && !one.disabled && one.tabIndex >= 0));
  window.focusedBefore = document.activeElement;
  return [];
})()`;
// Whether it says by its looks that the keyboard is there, itself or what it stands in.
const step = `(() => {
  const one = document.activeElement;
  const isNew = window.toReach.delete(one);
  const isSeen = [one, one.parentElement, one.parentElement?.parentElement].some((it) => it && getComputedStyle(it).outlineStyle !== 'none');
  return [...(isNew ? ['new'] : []), ...(isNew && !isSeen ? ['focus is not seen: ' + (one.ariaLabel ?? one.innerText)] : [])];
})()`;
const left = `(() => {
  window.focusedBefore.focus?.();
  return [...window.toReach].filter((one) => one.isConnected).map((one) => 'not reached with Tab: ' + (one.ariaLabel ?? one.innerText));
})()`;

// Goes on with Tab for as long as that comes to something that it had not reached. It may leave the page
// and come in again, so a few that are not new are no end.
const walk = async (browser: Browser, fruitless = 0): Promise<string[]> => {
  if (fruitless > 5) return listOf(browser, left);
  const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
  await browser.ask('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
  await browser.ask('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  const [isNew, ...wrong] = await listOf(browser, step);
  return [...wrong, ...(await walk(browser, isNew === undefined ? fruitless + 1 : 0))];
};
const byKeyboard = async (browser: Browser): Promise<string[]> => {
  if (browser.isTouched) return [];
  await listOf(browser, reach);
  return walk(browser);
};

const inLook = async (browser: Browser, name: string, look: string): Promise<string[]> => {
  const features = [{ name: 'prefers-color-scheme', value: look }];
  await browser.ask('Emulation.setEmulatedMedia', { features });
  await listOf(browser, drawn);
  if (pictures !== undefined) {
    const { data = '' } = await browser.ask('Page.captureScreenshot');
    await mkdir(pictures, { recursive: true });
    await writeFile(join(pictures, `${name}-${look}.png`), data, 'base64');
  }
  const found = await listOf(browser, wrongs);
  const faint = await listOf(browser, faintIcons);
  return [...found, ...faint].map((one) => `${name}, ${look}: ${one}`);
};

// What is wrong with the screen that is shown, light and dark: wider than the window, a text that is cut
// off and can be read nowhere else, a faint icon, a control without a name, or, where there is a keyboard, one that Tab
// does not come to.
export const lookOver = async (browser: Browser, name: string): Promise<string[]> => {
  const dark = await inLook(browser, name, 'dark');
  const light = await inLook(browser, name, 'light');
  const names = await nameless(browser);
  const keys = await byKeyboard(browser);
  return [...dark, ...light, ...[...names, ...keys].map((one) => `${name}, ${one}`)];
};
