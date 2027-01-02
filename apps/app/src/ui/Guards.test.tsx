// @vitest-environment happy-dom
import type { QueueItem } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { drawPage } from '../../test/DrawPage.tsx';
import { madeRow } from '../../test/made-row.ts';
import { mount } from '../../test/mount.ts';
import type { ChatItem } from '../chat/chat-item.ts';
import { ChatHistory } from './ChatHistory.tsx';
import { QueueList } from './QueueList.tsx';
import { RunningTurn } from './RunningTurn.tsx';
import { SessionItem } from './SessionItem.tsx';

// Nothing a box sends can do this as far as we know, so these are broken by hand.
const broken = <T extends object>(what: T, name: string): T =>
  Object.defineProperty(what, name, {
    get: () => {
      throw new TypeError('broken by the test');
    },
  });

const nobody: ReadonlySet<string> = new Set();
const none = (): undefined => undefined;

const answer = (key: string): ChatItem => ({ key, kind: 'answer', words: { text: key } });

const waiting = (id: string): QueueItem => ({
  id,
  from: 'operator',
  mode: 'steer',
  status: 'waiting',
  message: { text: id },
});

test('a message that cannot be drawn leaves the others', () => {
  const items = [answer('one'), broken(answer('two'), 'words'), answer('three')];
  const page = mount(
    <ChatHistory
      items={items}
      late={nobody}
      sought={{
        now: none,
        watch: () => none,
        to: none,
        typed: none,
        drop: none,
        isGone: () => false,
      }}
      session="s"
      names={() => ({ title: undefined, role: undefined })}
      read={vi.fn<() => Promise<never>>()}
      parts={drawPage([]).parts}
    />,
  );
  expect(page.textContent).toMatch(/one.*This message cannot be shown\..*three/u);
});

test('a message of the queue that cannot be drawn leaves the others', () => {
  const { parts } = drawPage([]);
  const queue = [broken(waiting('one'), 'message'), waiting('two')];
  const page = mount(
    <QueueList
      parts={parts}
      session="s"
      box="b"
      shown={{
        names: () => ({ title: undefined, role: undefined }),
        view: { state: 'ready', entries: [], queue, beside: [], older: false, tools: [] },
        out: { sends: [], failures: [], isStopping: () => false, asked: none },
        late: nobody,
      }}
      toBox={none}
    />,
  );
  expect(page.querySelectorAll('li')[0]?.textContent).toBe('This message cannot be shown.');
  expect(page.querySelectorAll('li')[1]?.textContent).toContain('two');
});

test('a session that cannot be drawn leaves its team', () => {
  const noDirector = undefined;
  const actions = {
    open: vi.fn<() => void>(),
    menu: vi.fn<() => void>(),
    move: vi.fn<() => void>(),
    canRename: () => false,
    teams: drawPage([]).parts.teams,
  };
  const one = {
    standing: 'finished',
    canPutAway: false,
    canMove: false,
    isDone: true,
    needsYou: false,
    key: 0,
  } as const;
  const member = { ...one, row: madeRow('builder'), team: [] };
  const item = { ...one, row: broken(madeRow('lead'), 'title'), team: [member] };
  const page = mount(
    <SessionItem
      item={item}
      now={0}
      current={member.row.session}
      director={noDirector}
      actions={actions}
    />,
  );
  expect(page.textContent).toContain('This session cannot be shown.');
  expect(page.textContent).toContain('builder');
});

test('what the agent is doing cannot take the chat with it, nor its text the button', () => {
  const stop = vi.fn<(turn: string) => void>();
  const running = { doing: undefined, stops: 't1' };
  const { parts } = drawPage([]);
  const shared = { parts, box: 'b', running, line: 'Working', isStopping: false, stop };
  const writing = broken({ turn: 't1', at: 0, text: '' }, 'text');
  const page = mount(<RunningTurn {...shared} view={{ tools: [], writing }} />);
  expect(page.textContent).toContain('What the agent is writing cannot be shown.');
  expect(page.querySelector('button')?.getAttribute('aria-label')).toBe('Stop');

  const view = broken({ tools: [], writing: undefined }, 'tools');
  const other = mount(<RunningTurn {...shared} view={view} />);
  expect(other.textContent).toBe('What the agent is doing cannot be shown.');
});
