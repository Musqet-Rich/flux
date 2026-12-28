import { expect, test } from 'vitest';

import type { AgentEvent } from '../agent.ts';
import { claudeTurn } from './claude-turn.ts';

const write = (id: string, path: string, tool = 'Write'): AgentEvent => ({
  kind: 'tool-started',
  id,
  tool,
  input: { file_path: path },
});
const done = (id: string, failed = false): AgentEvent => ({
  kind: 'tool-ended',
  id,
  output: '',
  failed,
});

test('files that were changed count once each, and only if it worked', () => {
  const turn = claudeTurn(() => {});
  turn.note({}, [
    write('1', 'a'),
    write('2', 'a', 'Edit'),
    write('3', 'b'),
    write('4', 'c', 'Read'),
  ]);
  turn.note({}, [done('1'), done('2'), done('3', true), done('4')]);
  expect(turn.facts()).toEqual({ files: 1 });
});

const answer = (speed: string): object => ({ message: { usage: { speed } } });

test('one fast answer makes the turn a fast one', () => {
  const turn = claudeTurn(() => {});
  turn.note({ ...answer('standard') }, []);
  expect(turn.facts()).toEqual({ files: 0, fast: false });
  turn.note({ ...answer('fast') }, []);
  turn.note({ ...answer('standard') }, []);
  expect(turn.facts()).toEqual({ files: 0, fast: true });
});

test('a notebook is a file as well', () => {
  const turn = claudeTurn(() => {});
  const input = { notebook_path: 'n' };
  turn.note({}, [{ kind: 'tool-started', id: '1', tool: 'NotebookEdit', input }, done('1')]);
  expect(turn.facts()).toEqual({ files: 1 });
});
