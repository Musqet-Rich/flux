import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from './browser.ts';
import { contrast } from './contrast.ts';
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

// What Tab has to come to. A page may go on drawing while somebody goes through it, so whatever has come since
// is put with it at each step.
const reach = `(() => {
  // Of a group of radio buttons Tab comes only to the one that is chosen.
  const isPassed = (one) => one.type === 'radio' && !one.checked;
  const within = document.querySelector('dialog:modal') ?? document.body;
  const used = [...within.querySelectorAll('button, a[href], input, select, textarea')]
    .filter((one) => one.checkVisibility() && !one.matches(':disabled') && one.tabIndex >= 0 && !isPassed(one));
  window.reached ??= new Set();
  window.borders ??= new Map();
  for (const box of used.map((one) => one.parentElement?.parentElement))
    if (box && !box.contains(document.activeElement)) window.borders.set(box, getComputedStyle(box).borderTopColor);
  window.toReach = new Set([...(window.toReach ?? []), ...used].filter((one) => one.isConnected && !window.reached.has(one)));
  return used.length;
})()`;
const begin = `(() => {
  window.toReach = window.reached = window.borders = undefined;
  window.focusedBefore = document.activeElement;
  ${reach};
  return [];
})()`;
// Whether that was new, how many steps a whole round has now, and how many are left. Then whether it says by
// its looks that the keyboard is there, itself or what it stands in: by a ring, if it is not drawn
// inside on its own colour, or by a border that was clearly another colour while the keyboard was elsewhere.
const step = `(() => {
  const round = ${reach};
  const one = document.activeElement;
  const isNew = window.toReach.delete(one);
  window.reached.add(one);
  const between = ${contrast};
  const isRing = ({ outlineStyle, outlineColor, outlineOffset, backgroundColor }) =>
    outlineStyle !== 'none' && !(parseFloat(outlineOffset) < 0 && outlineColor === backgroundColor);
  const isOther = ({ borderTopStyle, borderTopWidth, borderTopColor }, before) =>
    borderTopStyle !== 'none' && parseFloat(borderTopWidth) > 0 && between(borderTopColor, before) >= 3;
  const box = one.parentElement?.parentElement;
  const before = window.borders.get(box);
  const isSeen = [one, one.parentElement, box].some((it) => it && isRing(getComputedStyle(it)))
    || (before !== undefined && isOther(getComputedStyle(box), before));
  return [isNew ? 'new' : '', String(round), String(window.toReach.size), ...(isNew && !isSeen ? ['focus is not seen: ' + (one.ariaLabel ?? one.innerText)] : [])];
})()`;
const left = `(() => {
  window.focusedBefore.focus?.();
  return [...window.toReach].filter((one) => one.isConnected).map((one) => 'not reached with Tab: ' + (one.ariaLabel ?? one.innerText));
})()`;

// Goes on with Tab until nothing is left, or until a whole round came to nothing new. It may leave the page
// and come in again, and some take it that are none of these, so a round has a few more. A page that cannot be
// looked at says only that, and there it ends. No screen has a thousand controls, so past that many steps the page
// brings something new for ever.
const walk = async (browser: Browser, fruitless = 0, steps = 1): Promise<string[]> => {
  const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
  await browser.ask('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
  await browser.ask('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  const [isNew = '', round, more, ...wrong] = await listOf(browser, step);
  if (more === undefined) return [isNew];
  const without = isNew === 'new' ? 0 : fruitless + 1;
  if (more === '0' || without > Number(round) + 5)
    return [...wrong, ...(await listOf(browser, left))];
  if (steps > 1000)
    return [...wrong, 'Tab comes to something new for ever', ...(await listOf(browser, left))];
  return [...wrong, ...(await walk(browser, without, steps + 1))];
};

// Behind its last control Tab leaves the page, and the browser takes the focus from its window. That may come only
// once the next Tab is in the page again, and then the control there has the keyboard but not its ring. So for this
// walk the page counts as the one that is used, all the way.
const byKeyboard = async (browser: Browser): Promise<string[]> => {
  if (browser.isTouched) return [];
  await browser.ask('Emulation.setFocusEmulationEnabled', { enabled: true });
  const broken = await listOf(browser, begin);
  const found = broken.length > 0 ? broken : await walk(browser);
  await browser.ask('Emulation.setFocusEmulationEnabled', { enabled: false });
  return found;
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
