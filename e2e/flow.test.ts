import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { eventRows } from './event-rows.ts';
import { stackTest as test } from './stack-test.ts';
import type { Stack } from './start-stack.ts';

// The one end-to-end flow (engineering.md § Testing): pair, open a second tab of the same
// profile, start a session, watch the fake agent's turn land in both tabs, close the second,
// comment on a line of its diff, send the comment with a message, check the agent was sent
// that message with the comment's words and code, attach an image and check the agent was sent
// it as a block, then reload and check the timeline comes back whole. Every wait is
// Playwright's own; nothing sleeps.

const firstPrompt = 'Read notes.txt and write greeting.txt';
// An unbreakable run in backticks, wider than a phone: the bubble has to wrap it, not widen.
const longName = 'a_greeting_identifier_with_no_spaces_that_is_wider_than_the_phone_it_is_read_on';
const secondPrompt = `Change the greeting in \`${longName}\``;
const sentWithComment = `${secondPrompt}\n\nMy comment on greeting.txt:1-1:\n\n> Say hello instead\n\n\`\`\`greeting.txt:1-1\nhi there\n\`\`\``;
const thirdPrompt = 'What colour is this?';
const connected = /^Connected to flux@/u;
const png = fileURLToPath(new URL('./red.png', import.meta.url));

// A stream-json user message's content: a string, or blocks once an image rides along.
type Block = { type: 'text'; text: string } | { type: 'image'; source: { data: string } };
type Content = string | Block[];

// The lines the daemon wrote to the agent's stdin, one JSON message each. The file exists
// from the first prompt on, so a missing one is a failure, not something to wait out.
const agentContents = async (path: string): Promise<Content[]> =>
  (await readFile(path, 'utf8'))
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => (JSON.parse(line) as { message: { content: Content } }).message.content);

const textOf = (content: Content): string =>
  typeof content === 'string'
    ? content
    : content.map((block) => (block.type === 'text' ? block.text : '')).join('');

const agentMessages = async (path: string): Promise<string[]> =>
  (await agentContents(path)).map((content) => textOf(content));

// How far past its box each scrolls sideways, read in the page. A string, not a function, like
// `wipeStorage` below: the harness has no DOM types. Nothing may be wider than the viewport,
// since a phone that can pan sideways can pan and zoom the whole app. `.app` is the root that
// clips (App.vue), so it is measured rather than the document, which reads 0 whatever leaks
// inside it; the timeline is the one scroll container that must never scroll sideways.
const sidewaysOverflow = `(() => {
  const over = (el) => (el === null ? null : el.scrollWidth - el.clientWidth);
  return {
    app: over(document.querySelector('.app')),
    timeline: over(document.querySelector('.timeline')),
  };
})()`;

// The message box's height and how far the timeline is from its end: a one-line box is 21 px of
// text, 15 of padding and 2 of border.
const composerMetrics = `(() => {
  const box = document.querySelector('.composer textarea');
  const timeline = document.querySelector('.timeline');
  return {
    height: box.getBoundingClientRect().height,
    gap: timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight,
  };
})()`;

// How far the list screen has scrolled: a wheel moves it only if it is a scroll area, where a
// script could still scroll a clipped box a person cannot.
const listScrollTop = "document.querySelector('main > .list').scrollTop";

// The newest agent row's Manager tick, in px: Chromium draws it 13 square, and a checkbox that
// took the shared input width (base.css) would fill the row instead.
const managerTickWidth = `(() => {
  const tick = document.querySelector('.agent-row:last-child .agent-manager');
  return tick === null ? null : Math.round(tick.getBoundingClientRect().width);
})()`;

const noSidewaysOverflow = async (page: Page): Promise<void> => {
  expect(await page.evaluate(sidewaysOverflow)).toEqual({ app: 0, timeline: 0 });
};

// True only once the browser has the face, so a file the app fails to serve is caught here
// rather than by eye.
const interLoaded = `document.fonts.check('1em Inter')`;

// A fetch of the path by name, as a client that never reads the shell's icon link makes it,
// gets an icon and not the shell the single-page fallback serves for any other unknown path.
const faviconServed = async (page: Page, stack: Stack): Promise<void> => {
  const favicon = await page.request.get(`${stack.pwaUrl}/favicon.ico`);
  expect(favicon.headers()['content-type']).toBe('image/x-icon');
  expect((await favicon.body()).subarray(0, 4)).toEqual(Buffer.from([0, 0, 1, 0]));
};

// On a phone the sessions are a tree in a left drawer behind the tree button (ADR 0042 § 17), a
// modal dialog: open, it is the one way to a session; a row opens it and shuts the drawer.
const openTree = async (page: Page): Promise<Locator> => {
  await page.getByRole('button', { name: /^Session tree/u }).click();
  const drawer = page.getByRole('dialog', { name: 'Sessions' });
  await expect(drawer).toBeVisible();
  return drawer;
};

const openFromTree = async (page: Page, title: RegExp): Promise<void> => {
  const drawer = await openTree(page);
  await drawer.getByRole('button', { name: title }).click();
  await expect(drawer).toBeHidden();
};

const pair = async (page: Page, stack: Stack): Promise<void> => {
  await page.context().clock.setSystemTime(new Date('2026-08-29T12:00:00.000Z'));
  await page.goto(stack.pwaUrl);
  await page.getByLabel('Or paste the link').fill(stack.pairingUrl);
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
  await expect(page.getByRole('main').getByText('No sessions yet.')).toBeVisible();
  await expect(page.locator('.status')).toHaveText(connected);
  // The built app registers its service worker; the dev server never does.
  await expect
    .poll(() =>
      page
        .context()
        .serviceWorkers()
        .map((worker) => worker.url()),
    )
    .toEqual([`${stack.pwaUrl}/sw.js`]);
};

// A second tab of the same browser profile is the same device on its own connection
// (protocol.md § 3, Handshake): it handshakes with the stored key, and neither tab is
// disturbed by the other's frames.
const openSecondTab = async (page: Page, stack: Stack): Promise<Page> => {
  const other = await page.context().newPage();
  await other.goto(stack.pwaUrl);
  await expect(other.getByText(connected)).toBeVisible();
  await expect(page.getByText(connected)).toBeVisible();
  return other;
};

const createSession = async (page: Page): Promise<void> => {
  await page.locator('.empty').getByRole('button', { name: 'New session' }).click();
  await page.getByLabel('Repository').selectOption({ label: 'demo' });
  await page.getByLabel('Branch').fill('e2e/greeting');
  // A model and an effort fill the toolbar's chip out to the width it has on a real session.
  await page.getByLabel('Model (optional)').fill('opus');
  await page.getByLabel('Effort (optional)').fill('high');
  await page.getByLabel('First message').fill(firstPrompt);
  await page.getByRole('button', { name: 'Start agent' }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/u);
  await expect(page.locator('.toolbar .branch')).toHaveText('(e2e/greeting)');
  // The chip names what runs, not what was typed (ADR 0028): the fake agent's first call names
  // `claude-fable-5` and no transcript exists for an effort, so `fable-5`, whole on the title.
  await expect(page.locator('.spec-chip')).toHaveText('fable-5');
  await expect(page.locator('.spec-chip')).toHaveAttribute('title', 'Claude Code · claude-fable-5');
};

const firstTurn = async (page: Page): Promise<void> => {
  const timeline = page.locator('.timeline');
  await expect(timeline.locator('.item.user .markdown')).toHaveText(firstPrompt);
  await expect(timeline.locator('.item.assistant .markdown').first()).toHaveText(
    'Reading notes.txt, then writing greeting.txt.',
  );
  await expect(timeline.locator('.item.assistant .markdown').last()).toHaveText(
    'notes.txt contains "hello", and greeting.txt has been created with "hi there".',
  );
  // The reply landed after the tool calls, so they are history, folded behind one line; opened,
  // each row is there and its detail still opens. (Every fixture turn ends in a reply, so a flat
  // trailing run is the unit tests' to cover.) Lines the adapter does not read are logged as
  // `raw` and never rendered, so the tool rows are the only `.tool` items.
  const fold = timeline.locator('details.fold');
  await expect(fold.locator('summary')).toHaveText('2 tool calls');
  const tools = timeline.locator('.item.tool .summary');
  await expect(tools.first()).toBeHidden();
  await fold.locator('summary').click();
  await expect(tools).toHaveText([
    'Bash: cat notes.txt',
    'Bash ok, 1 line',
    /^Write /u,
    'Write ok',
  ]);
  await tools.first().click();
  await expect(timeline.locator('.item.tool .detail')).toContainText('"command": "cat notes.txt"');
  await expect(timeline.getByText('Agent idle')).toBeVisible();
  // The bar now carries the fixture's rate windows, unreset by `pair`'s clock (2026-08-29 13:50).
  await expect(page.locator('.windows')).toBeVisible();
  await noSidewaysOverflow(page);
};

// The second tab, which never spoke after its hello, got the turn too; closing it leaves
// the first tab to carry the rest of the flow on its own.
const secondTabSawTurn = async (other: Page): Promise<void> => {
  await openFromTree(other, /e2e\/greeting/u);
  await expect(other.locator('.here .title')).toHaveText('e2e/greeting');
  await expect(other.locator('.timeline .item.assistant .markdown').last()).toHaveText(
    'notes.txt contains "hello", and greeting.txt has been created with "hi there".',
  );
  await expect(other.getByText(connected)).toBeVisible();
  await other.close();
};

// A wide window (ADR 0033, ADR 0042 § 17): the session tree is a sidebar, no tabs; Changes opens
// beside the chat, the chat still there, the divider between them, and the pane's close returns
// to the chat alone. Narrower, under 64rem, the same route is the Changes screen on its own and
// folds the sidebar to its rail until it closes; the tree button folds it for good, on this
// device. Back on the phone's width the sidebar is gone.
const splitOnWide = async (page: Page): Promise<void> => {
  await page.setViewportSize({ width: 1280, height: 812 });
  const tree = page.locator('#tree-sidebar');
  const rail = page.locator('#sidebar-tree-button');
  await expect(tree.getByRole('navigation', { name: 'Sessions' })).toBeVisible();
  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(page.locator('.split')).toBeVisible();
  await expect(tree).toBeVisible();
  await expect(page.locator('.session .composer textarea')).toBeVisible();
  await expect(page.locator('.panel .count')).toHaveText('1 changed');
  await expect(page.getByRole('separator', { name: 'Resize panes' })).toBeVisible();
  await page.getByRole('button', { name: 'Close pane' }).click();
  await expect(page.locator('.split')).toHaveCount(0);
  await expect(page.locator('.session .composer textarea')).toBeFocused();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/u);
  await page.setViewportSize({ width: 900, height: 812 });
  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(page.locator('.panel .count')).toHaveText('1 changed');
  await expect(tree).toBeHidden();
  await expect(rail).toBeVisible();
  await page.goBack();
  await expect(tree).toBeVisible();
  await rail.click();
  await expect(tree).toBeHidden();
  expect(await page.evaluate("localStorage.getItem('flux.sidebarFolded')")).toBe('true');
  await rail.click();
  await expect(tree).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(rail).toBeHidden();
};

const commentOnDiff = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Changes' }).click();
  await expect(page.locator('.count')).toHaveText('1 changed');
  // The row's Edit button is named for the file too, and the file button's own name opens with
  // its status letter, `A` from the log's copy or `?` once the fresh `git.status` has landed.
  await page.locator('.file', { hasText: 'greeting.txt' }).click();
  await expect(page.locator('.path')).toHaveText('greeting.txt');
  await page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: '1' }).click();
  await page.getByLabel('Comment on line 1').fill('Say hello instead');
  await page.getByRole('button', { name: 'Add comment' }).click();
  // The diff's changed-line highlight is a colour-mix over a light-dark() token; it must
  // resolve to a colour, not vanish, under the light scheme chosen before this.
  await expect(page.locator('.cm-changedLine').first()).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await expect(page.locator('.comment .where')).toHaveText('greeting.txt:1');
  await expect(page.locator('.comment .text')).toHaveText('Say hello instead');
};

// In Settings, a fresh box has one Agent, the seeded Help; a new row's Manager tick is
// tick-sized, and the row is deleted again, leaving nothing to save.
const addAndDeleteAgent = async (page: Page): Promise<void> => {
  await expect(page.locator('.agent-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add agent' }).click();
  await expect(page.locator('.agent-row')).toHaveCount(2);
  expect(await page.evaluate(managerTickWidth)).toBe(13);
  await page.locator('.agent-delete').last().click();
  await expect(page.locator('.agent-row')).toHaveCount(1);
  await expect(
    page.locator('.agents-editor').getByRole('button', { name: 'Saved' }),
  ).toBeDisabled();
};

// Which Enter sends, the light scheme and the theme are choices kept on this device, made in
// Settings and applied at once; the session's row in the tree brings the operator back to the
// composer.
const chooseEnterToSend = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Settings' }).click();
  await addAndDeleteAgent(page);
  await page.getByLabel('Send with').selectOption('enter');
  await page.getByLabel('Light or dark').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
  // The phone's status bar colour follows the page.
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    'rgb(245, 246, 248)',
  );
  // A theme re-colours the page, the status bar with it: Nord's light background.
  await page.getByLabel('Theme').selectOption('Nord');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(236, 239, 244)');
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    'rgb(236, 239, 244)',
  );
  // A font is served from the app itself, and the page is set in it: the family loads, which
  // a missing file would not, ahead of the platform stack, and the theme stays Nord.
  await page.getByLabel('Text font').selectOption('Inter');
  await expect(page.locator('body')).toHaveCSS('font-family', /^Inter, system-ui/u);
  await expect.poll(() => page.evaluate(interLoaded)).toBe(true);
  await expect(page.getByLabel('Theme')).toHaveValue('Nord');
  // Kept in this device's storage, so all of it is still there after a reload, the scheme
  // from the first paint.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(236, 239, 244)');
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
    'content',
    'rgb(236, 239, 244)',
  );
  await expect(page.getByLabel('Theme')).toHaveValue('Nord');
  await expect(page.getByLabel('Text font')).toHaveValue('Inter');
  await expect(page.locator('body')).toHaveCSS('font-family', /^Inter, system-ui/u);
  await expect(page.getByLabel('Send with')).toHaveValue('enter');
  await openFromTree(page, /e2e\/greeting/u);
  await expect(page.getByPlaceholder('Message the agent')).toBeVisible();
};

// With Enter chosen, Ctrl+Enter breaks the line where it used to send, and Enter sends; the
// trailing line break is trimmed off the message.
const sendWithComment = async (page: Page, stack: Stack): Promise<void> => {
  const timeline = page.locator('.timeline');
  await page.getByRole('button', { name: 'Back to changes' }).click();
  await page.getByRole('button', { name: 'Back to session' }).click();
  await expect(page.locator('.comment .where')).toHaveText('greeting.txt:1');
  const box = page.getByPlaceholder('Message the agent');
  await expect.poll(() => page.evaluate(composerMetrics)).toEqual({ height: 38, gap: 0 });
  await box.fill(secondPrompt);
  // The prompt wraps to four lines at a phone's width; the break adds a fifth (21 px each), and
  // the timeline stays at its tail as the box takes its room.
  await expect.poll(() => page.evaluate(composerMetrics)).toEqual({ height: 101, gap: 0 });
  await box.press('Control+Enter');
  await expect(box).toHaveValue(`${secondPrompt}\n`);
  await expect.poll(() => page.evaluate(composerMetrics)).toEqual({ height: 122, gap: 0 });
  await box.press('Enter');
  await expect(page.locator('.comment')).toHaveCount(0);
  await expect(timeline.getByText('1 comment(s) sent')).toBeVisible();
  await expect(timeline.locator('.item.assistant .markdown').last()).toHaveText(
    'greeting.txt now says "hi again".',
  );
  await expect(timeline.locator('.item.user').last().locator('code')).toHaveText(longName);
  await noSidewaysOverflow(page);
  await expect.poll(() => agentMessages(stack.agentStdin)).toEqual([firstPrompt, sentWithComment]);
};

// A PNG picked through the + button's file input shows as a chip with a thumbnail, uploads,
// and goes with the message: the bubble shows the thumbnail (fetched back from the box), and
// the agent's stdin carries the image as a base64 block beside the text (ADR 0020).
const attachImage = async (page: Page, stack: Stack): Promise<void> => {
  const timeline = page.locator('.timeline');
  await page.locator('.composer input[type="file"]').setInputFiles(png);
  await expect(page.locator('.chips .chip .name')).toHaveText('red.png');
  await expect(page.locator('.chips .chip img')).toBeVisible();
  await page.getByPlaceholder('Message the agent').fill(thirdPrompt);
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.chips .chip')).toHaveCount(0);
  const bubble = timeline.locator('.item.user').last();
  await expect(bubble.locator('.markdown')).toHaveText(thirdPrompt);
  await expect(bubble.locator('.files img')).toBeVisible();
  await expect(bubble.locator('.files img')).toHaveAttribute('src', /^blob:/u);
  // A tap on the thumbnail opens the image full-size; × closes it.
  await bubble.getByRole('button', { name: 'Open red.png' }).click();
  const overlay = page.getByRole('dialog', { name: 'Image' });
  await expect(overlay.locator('img')).toHaveAttribute('src', /^blob:/u);
  await overlay.getByRole('button', { name: 'Close' }).click();
  await expect(overlay).toHaveCount(0);
  // The fake cycles through the fixture's two turns, so the third message gets the first reply.
  await expect(timeline.locator('.item.assistant .markdown').last()).toHaveText(
    'notes.txt contains "hello", and greeting.txt has been created with "hi there".',
  );
  const data = (await readFile(png)).toString('base64');
  await expect
    .poll(async () => (await agentContents(stack.agentStdin)).at(-1))
    .toEqual([
      {
        type: 'text',
        text: expect.stringMatching(
          /^What colour is this\?\n\nAttached: .*red\.png \(image\/png, 75 B\)$/u,
        ),
      },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
    ]);
};

// Every IndexedDB database the page has, deleted; the page's own connection closes on the
// reload that follows, which is when a blocked deletion goes through. A string, not a
// function: the harness is a Node program and has no DOM types to write this against.
const wipeStorage = `indexedDB.databases().then((dbs) => Promise.all(dbs.map((db) =>
  new Promise((done) => {
    const req = indexedDB.deleteDatabase(db.name);
    req.onsuccess = req.onerror = req.onblocked = () => done(null);
  }))))`;

// The timeline leaves these in the log unrendered (architecture.md, `SessionView`):
// `files.changed` now rides the Changes button count instead of a timeline row, and
// `agent.spec` the toolbar's chip; `turn.started` is the box's routing record.
const hidden = new Set(['raw', 'rate_limit', 'files.changed', 'agent.spec', 'turn.started']);

// A wiped device: nothing cached, not even the pairing, so after the reload the timeline can
// only come from events.sync, from seq 0, and must match what the log holds: one row per
// event of a rendered type, once each, with the hidden types still in the log, gap-free.
const reloadCold = async (page: Page, stack: Stack): Promise<void> => {
  const items = page.locator('.timeline .item');
  const session = new URL(page.url()).pathname.slice('/s/'.length);
  // Text content, not inner text: the rows inside a closed fold are not laid out.
  const before = await items.allTextContents();
  await page.evaluate(wipeStorage);
  await page.reload();
  await page.getByLabel('Or paste the link').fill(await stack.pair());
  await page.getByRole('button', { name: 'Pair', exact: true }).click();
  await expect(page.locator('.status')).toHaveText(connected);
  await openFromTree(page, /e2e\/greeting/u);
  await expect(items).toHaveText(before);
  const rows = eventRows(stack.database, session);
  expect(rows.map((row) => row.seq)).toEqual(rows.map((_, index) => index + 1));
  expect(rows.filter((row) => !hidden.has(row.type))).toHaveLength(before.length);
  expect(rows.filter((row) => hidden.has(row.type)).map((row) => row.type)).toEqual(
    expect.arrayContaining(['raw', 'rate_limit', 'files.changed', 'agent.spec']),
  );
};

// Archiving takes the session out of the tree and into the Archived section of the list screen;
// reopening brings it back with its timeline whole, the attached image's thumbnail included:
// archiving keeps a session's attachments (ADR 0020), only deleting it takes them. The drawer
// left empty closes on Escape, the focus back on the tree button.
const archiveAndReopen = async (page: Page): Promise<void> => {
  const items = page.locator('.timeline .item');
  const before = await items.allTextContents();
  await page.getByRole('button', { name: 'Session menu' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByRole('main').getByText('No sessions yet.')).toBeVisible();
  const drawer = await openTree(page);
  await expect(drawer.getByText('No sessions yet.')).toBeVisible();
  await expect(drawer.locator('.row')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('button', { name: /^Session tree/u })).toBeFocused();
  // A window too short for the list: its rows are reached by scrolling the list screen, not lost
  // below the status bar.
  await page.setViewportSize({ width: 375, height: 200 });
  await page.getByText('Archived (1)').click();
  await page.locator('main > .list').hover();
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(listScrollTop)).toBeGreaterThan(0);
  const reopen = page.getByRole('button', { name: 'Reopen' });
  await expect(reopen).toBeInViewport();
  await page.setViewportSize({ width: 375, height: 812 });
  await reopen.click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/u);
  await expect(page.locator('.toolbar .branch')).toHaveText('(e2e/greeting)');
  await expect(items).toHaveText(before);
  await expect(page.locator('.item.user .files img').last()).toHaveAttribute('src', /^blob:/u);
};

// The Preview tab (ADR 0044), reached from the panel strip over Changes: an https address with a
// port, as Tailscale Serve gives one, is saved, shown in the bar as host and port, linked for a new
// tab and framed. The `.invalid` host never resolves, so the frame's request failing is the proof
// it was made: the relay's CSP (`frame-src https:`) let it through rather than refusing it.
const previewUrl = 'https://preview.invalid:5173';

const setPreview = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Changes' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}\/preview$/u);
  await expect(page.getByText('Tailscale Serve')).toBeVisible();
  await page.getByLabel('Preview URL').fill(previewUrl);
  const framed = page.waitForEvent('requestfailed', (r) => r.url().startsWith(previewUrl));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.preview .host')).toHaveText('preview.invalid:5173');
  await expect(page.getByRole('link', { name: 'Open in new tab' })).toHaveAttribute(
    'href',
    previewUrl,
  );
  await expect(page.locator('iframe.frame')).toHaveAttribute('src', previewUrl);
  await framed;
  await page.getByRole('button', { name: 'Back to session' }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/u);
};

test('pair, run an agent, comment on its diff, send, reload', async ({ page, stack }) => {
  await test.step('/favicon.ico is the app icon, not the shell', () => faviconServed(page, stack));
  await test.step('pair by pasting the link flux pair printed', () => pair(page, stack));
  const other = await test.step('a second tab connects as the same device', () =>
    openSecondTab(page, stack));
  await test.step('create a session on a new branch of the demo repo', () => createSession(page));
  await test.step('the reply and its tool calls arrive in the timeline', () => firstTurn(page));
  await test.step('the second tab saw the turn too, then closes', () => secondTabSawTurn(other));
  await test.step('choose Enter as the send key and the light scheme in Settings', () =>
    chooseEnterToSend(page));
  await test.step('open Changes beside the chat on a wide window', () => splitOnWide(page));
  await test.step('comment on a line of the diff', () => commentOnDiff(page));
  await test.step('send it with a message; the agent gets the reference', () =>
    sendWithComment(page, stack));
  await test.step('attach an image; the agent gets it as a block', () => attachImage(page, stack));
  await test.step('wiped and reloaded, the timeline is the event log, whole', () =>
    reloadCold(page, stack));
  await test.step('archived into the list, reopened with its timeline', () =>
    archiveAndReopen(page));
  await test.step('set a Preview URL from the panel strip; the frame is let through', () =>
    setPreview(page));
});
