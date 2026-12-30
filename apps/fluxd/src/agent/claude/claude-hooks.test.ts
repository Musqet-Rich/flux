import { expect, test } from 'vitest';

import { rounds } from '../../../test/rounds.ts';
import { type ClaudeHooks, claudeHooks } from './claude-hooks.ts';
import { claudeQuestions } from './claude-questions.ts';

const asks = (input: object, event = 'SessionStart'): Readonly<Record<string, unknown>> => ({
  type: 'control_request',
  request_id: 'r1',
  request: { subtype: 'hook_callback', callback_id: event, input },
});
const compacted = asks({ hook_event_name: 'SessionStart', source: 'compact' });
const answer = (response: object): object => ({
  type: 'control_response',
  response: { subtype: 'success', request_id: 'r1', response },
});
const told = (words: string): object =>
  answer({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: words } });
const nothing = answer({});

interface Asked {
  readonly hooks: ClaudeHooks;
  readonly wrote: readonly object[];
  readonly logged: readonly string[];
}

// Hooks of which the one for a compacted context does this.
const hooked = (
  doing: (input: object) => object | undefined | Promise<object | undefined>,
  withinMs?: number,
): Asked => {
  const wrote: object[] = [];
  const logged: string[] = [];
  const parts = {
    write: (one: object) => {
      wrote.push(one);
    },
    log: (text: string) => {
      logged.push(text);
    },
    start: {},
    ...(withinMs !== undefined && { withinMs }),
  };
  return { hooks: claudeHooks(parts, { SessionStart: doing }), wrote, logged };
};

// What is written when fluxd has these words for an agent that compacted.
const said = async (words: string | null, message = compacted): Promise<object[]> => {
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  claudeQuestions(write, () => {}, { afterCompact: () => words ?? undefined }).asked(message);
  await rounds(2);
  return wrote;
};

test('Claude is told what the agent is to know once its context was compacted', async () => {
  expect(await said('made up')).toEqual([told('made up')]);
  expect(await said(null)).toEqual([nothing]);
});

test('what is asked at any other moment gets an empty answer', async () => {
  expect(await said('made up', asks({ source: 'clear' }))).toEqual([nothing]);
  expect(await said('made up', asks({ source: 'startup' }))).toEqual([nothing]);
  expect(await said('made up', asks({ source: 'compact' }, 'Stop'))).toEqual([nothing]);
});

test('what Claude would not hand on whole is not given', async () => {
  const most: number[] = [];
  const start = {
    afterCompact: (characters: number) => {
      most.push(characters);
      return 'x'.repeat(characters);
    },
  };
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  claudeHooks({ write, log: () => {}, start }).asked(compacted);
  await rounds(2);
  expect(wrote).toEqual([told('x'.repeat(10_000))]);
  expect(most).toEqual([10_000]);
  expect(await said('x'.repeat(10_001))).toEqual([nothing]);
});

test('it is asked for only if there is something that answers', () => {
  const parts = { write: () => {}, log: () => {} };
  expect(claudeHooks({ ...parts, start: {} }).events).toEqual([]);
  expect(claudeHooks({ ...parts, start: { afterCompact: () => 'a' } }).events).toEqual([
    'SessionStart',
  ]);
  expect(
    claudeHooks({ ...parts, start: { afterCompact: () => 'a', atEnd: () => 'b' } }).events,
  ).toEqual(['SessionStart', 'Stop']);
});

test.each([
  ['is to do something first', 'made up', { decision: 'block', reason: 'made up' }],
  ['may end', undefined, {}],
])('a turn that %s', (_, words, response) => {
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  const hooks = claudeHooks({ write, log: () => {}, start: { atEnd: () => words } });
  // It is said of a turn that a hook of the person's own had go on as well.
  hooks.asked(asks({ hook_event_name: 'Stop', stop_hook_active: true }, 'Stop'));
  expect(wrote).toEqual([answer(response)]);
});

const fails = (): never => {
  throw new Error('made up');
};

test('a question that fails here lets the turn end', async () => {
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  claudeHooks({ write, log: () => {}, start: { atEnd: fails } }).asked(asks({}, 'Stop'));
  await rounds(2);
  expect(wrote).toEqual([nothing]);
});

test('a hook that fails does not hold Claude up', async () => {
  const { hooks, wrote, logged } = hooked(() => {
    throw new Error('made up');
  });
  expect(hooks.asked(compacted)).toBe(true);
  await rounds(2);
  expect(wrote).toEqual([nothing]);
  expect(logged).toEqual(['a hook failed: Error: made up']);
  const later = hooked(() => Promise.reject(new Error('made up')));
  later.hooks.asked(compacted);
  await rounds(2);
  expect(later.wrote).toEqual([nothing]);
});

test('an answer that takes too long is an empty one, and what comes after it is not said', async () => {
  const late = Promise.withResolvers<object>();
  const { hooks, wrote, logged } = hooked(() => late.promise, 1);
  hooks.asked(compacted);
  await expect.poll(() => wrote).toEqual([nothing]);
  expect(logged).toEqual(['a hook did not answer in time']);
  late.resolve({ decision: 'block' });
  await rounds(2);
  expect(wrote).toHaveLength(1);
});

test('one that Claude takes back is closed at once, and only that one', async () => {
  const late = Promise.withResolvers<object>();
  const { hooks, wrote } = hooked(() => late.promise);
  hooks.asked(compacted);
  hooks.dropped({ type: 'control_cancel_request', request_id: 'r2' });
  expect(wrote).toEqual([]);
  hooks.dropped({ type: 'control_cancel_request', request_id: 'r1' });
  expect(wrote).toEqual([nothing]);
  late.resolve({ decision: 'block' });
  await rounds(2);
  expect(wrote).toHaveLength(1);
});

test('words that count as given are written before Claude can take the question back', () => {
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  const hooks = claudeHooks({ write, log: () => {}, start: { afterCompact: () => 'made up' } });
  hooks.asked(compacted);
  hooks.dropped({ type: 'control_cancel_request', request_id: 'r1' });
  expect(wrote).toEqual([told('made up')]);
});

test('any other request is left to whoever it is for', () => {
  const { hooks, wrote } = hooked(() => ({}));
  expect(hooks.asked({ request_id: 'r1', request: { subtype: 'can_use_tool' } })).toBe(false);
  expect(wrote).toEqual([]);
});
