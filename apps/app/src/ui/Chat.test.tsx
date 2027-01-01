import type { SessionRow } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { DrawnPage } from '../../test/DrawPage.tsx';
import { drawPage } from '../../test/DrawPage.tsx';
import { made } from '../../test/hand-line.ts';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const open = idOf('one');

interface Shown {
  entries?: [kind: string, body: unknown][];
  queue?: unknown[];
  row?: Partial<SessionRow>;
  older?: boolean;
}

const chat = ({ entries = [], queue = [], row = {}, older = false }: Shown): DrawnPage => {
  const page = drawPage([madeRow('one', row)], { open });
  page.seam.line.page(
    entries.map(([kind, body], at) => made({ seq: at + 1, kind, body })),
    99,
    older,
    queue.map((body, at) => made({ seq: at + 50, kind: 'queue', body })),
  );
  return page;
};

const words = (page: string): string =>
  page
    .replace(/^.*?<main/su, '<main')
    .replaceAll(/<[^>]*>/gu, ' ')
    .replaceAll(/\s+/gu, ' ');

const said = (text: string): [string, unknown] => ['msg.agent', { turn: 't1', text }];

const item = (id: string, more: object): object => ({
  id,
  from: 'operator',
  mode: 'queue',
  status: 'waiting',
  message: { text: `text of ${id}` },
  ...more,
});

test('what an agent writes is text, also in a link, in code and while it is being written', () => {
  const bad = '<img src=x onerror=alert(1)>';
  const page = chat({
    entries: [said(`${bad}\n\`\`\`\n${bad}\n\`\`\`\nhttps://example.invalid/"${bad}`)],
    row: {
      state: madeState({ run: 'working', doing: 'turn', turn: { id: 't2', openedBy: 'message' } }),
    },
  });
  page.seam.line.live('stream', { session: open, turn: 't2', at: 0, text: bad });
  const drawn = page.draw();
  expect(drawn).not.toContain('<img');
  expect(drawn.match(/&lt;img/gu)).toHaveLength(4);
  expect(drawn).toMatch(/<pre class="code"><code>&lt;img/u);
});

test('only an address of the web is a link, and it leaves the page alone', () => {
  const page = chat({
    entries: [said('javascript:alert(1) data:text/html,x https://example.invalid/a')],
  });
  expect(page.draw().match(/<a [^>]*>/gu)).toEqual([
    '<a href="https://example.invalid/a" target="_blank" rel="noopener noreferrer">',
  ]);
});

test('one broken or unknown entry leaves the others', () => {
  const page = chat({
    entries: [said('before'), ['msg.agent', 7], ['later.kind', {}], said('after')],
  });
  expect(words(page.draw())).toMatch(/before .*Something newer happened here.* after/u);
});

test('the queue is in the order of the box, each with what can be done', () => {
  const page = chat({
    queue: [
      item('b', { mode: 'steer' }),
      item('c', { status: 'held', from: 'flux' }),
      item('a', {}),
    ],
  });
  const expected =
    /text of b Steer\. Read as soon as it can be\. Remove text of c Queued\. Held until you write or send it\. From Flux\. Send now Remove text of a Queued\. Waits for its turn\. Send now Remove/u;
  expect(words(page.draw())).toMatch(expected);
  // Once asked, it is not asked again.
  page.parts.actions.sendNow(open, 'a');
  expect(words(page.draw())).toMatch(
    /Waits for its turn\. Send now is on its way\. (?!Send now|Edit|Remove)/u,
  );
});

test('Stop is there while a turn runs, and says that it was pressed', () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const page = chat({ row: { state: madeState({ run: 'working', doing: 'turn', turn }) } });
  expect(page.draw()).toMatch(/Working<\/span><button[^>]*aria-label="Stop"/u);
  page.parts.actions.stop(open, 't2');
  expect(page.draw()).toMatch(
    /Stopping<\/span><button[^>]*aria-label="Stop"[^>]*aria-disabled="true"/u,
  );
  expect(chat({}).draw()).not.toContain('"Stop"');
});

test('the answers to choose from go once the operator has written', () => {
  const page = chat({ entries: [['choices', { turn: 't1', options: ['Now', 'Later'] }]] });
  expect(words(page.draw())).toContain('Now Later');
  page.parts.actions.send(open, 'Now', 'steer');
  expect(words(page.draw())).not.toContain('Later');
});

test('a message that was refused says so in its session, and above the list outside it', () => {
  const page = chat({});
  page.parts.actions.send(open, 'Hello', 'steer');
  page.seam.line.refuse(page.seam.line.last('command.send'), 'not_allowed');
  const inside = page.draw();
  expect(words(inside)).toContain('Hello Not sent: it is not allowed. Edit and send again Dismiss');
  expect(inside).not.toContain('class="lost"');

  // The session was deleted: its chat is gone, and what failed is not.
  const gone = drawPage([], { open });
  gone.parts.actions.send(open, 'Hello', 'steer');
  gone.seam.line.refuse(gone.seam.line.last('command.send'), 'not_allowed');
  const outside = gone.draw();
  expect(words(outside)).toContain('This session is not in your list.');
  expect(outside).toMatch(/class="lost".*?Hello.*?Not sent: it is not allowed\..*?Dismiss/u);
});

test('a draft is in the box again when its session is', () => {
  const page = chat({});
  page.parts.drafts.of(open).set('half <a> thought');
  page.seam.line.events.closed();
  expect(page.draw()).toMatch(/<textarea[^>]*>half &lt;a&gt; thought<\/textarea>/u);
});

test('older messages can be asked for with a button, also after that has failed', () => {
  const page = chat({ entries: [said('new')], older: true });
  expect(words(page.draw())).toContain('Older messages');
  page.parts.chat.loadOlder();
  page.seam.line.refuse(page.seam.line.last('session.page'), 'failed');
  expect(words(page.draw())).toContain('Older messages could not be loaded. Try again');
  expect(words(chat({ entries: [said('new')] }).draw())).not.toContain('Older messages');
});

test('a text that was cut says there is more of it', () => {
  const page = chat({ entries: [['msg.agent', { turn: 't1', text: 'start', whole: 'w1' }]] });
  expect(words(page.draw())).toContain('start This text is longer. Show all of it');
});

test('every button and field has a name', () => {
  const page = chat({ entries: [said('x')] }).draw();
  expect(page).toMatch(/<textarea[^>]*aria-label="Message"/u);
  for (const [button] of page.matchAll(/<button.*?<\/button>/gu)) {
    expect(button).toMatch(/aria-label="[^"]+"|>[^<]*[a-z][^<]*</iu);
  }
});
