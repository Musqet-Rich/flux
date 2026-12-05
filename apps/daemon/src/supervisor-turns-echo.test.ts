import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import type { Pending } from './claude/map-claude-line.ts';
import { mapClaudeLine } from './claude/map-claude-line.ts';
import { parseStreamLine } from './claude/parse-stream-line.ts';
import type { TurnState } from './supervisor-turns.ts';
import { supervisorTurns } from './supervisor-turns.ts';
import { turnProvenance } from './turn-provenance.ts';

// The turn binder and turn provenance fed a real capture (fixtures/claude/queued-mid-turn): a
// write sent while a turn runs is echoed inside that turn (`--replay-user-messages`), so the turn's
// end consumes it at once, with no settle window, where without the echo it would wait 30 seconds.

const lines = readFileSync(
  new URL('../test/fixtures/claude/queued-mid-turn.jsonl', import.meta.url),
  'utf8',
)
  .split('\n')
  .filter((l) => l !== '');

const first = 'Use the Bash tool to run `sleep 6`, then reply with the single word first.';
const second = 'Reply with the single word second.';

const fresh = (): TurnState => ({
  session: 's1',
  state: 'idle',
  queued: [],
  fromSend: false,
  started: false,
  ownEcho: null,
  operatorTurn: false,
  settle: null,
  queue: Promise.resolve(),
  provenance: turnProvenance.fresh(true),
});

// Replays the capture as the supervisor reads it: the first write starts the turn, the second is
// sent as the Bash call starts, and each line's signals go where create-session-supervisor.ts
// sends them. `keep` drops lines, to see the same run without its echoes.
const replay = (keep: (raw: string) => boolean) => {
  const t = fresh();
  const pending: Pending = { tools: new Map(), thinking: null, agents: new Map() };
  const own = supervisorTurns.markWrite(t, 'operator', true, first);
  turnProvenance.wrote(t, ['operator'], true, false, [1], own);
  t.state = 'running';
  turnProvenance.edge(t);
  const echoes: string[] = [];
  let end: ReturnType<typeof supervisorTurns.ended> | null = null;
  for (const raw of lines.filter((l) => keep(l))) {
    const line = parseStreamLine(raw);
    if (line === null) continue;
    const mapped = mapClaudeLine(line, pending, '/w');
    if (mapped.turnStart === true || mapped.running === true || mapped.context !== undefined) {
      supervisorTurns.started(t);
    }
    if (line.kind === 'task_started') {
      const id = supervisorTurns.markWrite(
        t,
        { manager: 'm1' },
        supervisorTurns.startsTurn(t),
        second,
      );
      turnProvenance.wrote(t, [{ manager: 'm1' }], false, false, [2], id);
    }
    if (mapped.echoed !== undefined) {
      echoes.push(mapped.echoed);
      expect(mapped.events).toEqual([]);
      supervisorTurns.heard(t, mapped);
    }
    if (mapped.turnEnded === true) {
      end = supervisorTurns.ended(t);
      turnProvenance.ended(t, end.unconsumed);
    }
  }
  if (t.settle !== null) clearTimeout(t.settle);
  return { t, echoes, end, settling: t.settle !== null };
};

test('the write folded into the running turn is consumed at its end, with no settle window', () => {
  const run = replay(() => true);
  expect(run.echoes).toEqual([first, second]);
  expect(run.end).toEqual({ fromSend: true, unconsumed: false });
  expect(run.settling).toBe(false);
  expect(turnProvenance.hasUnconsumed(run.t)).toBe(false);
});

test('without its echo the same write waits out the settle window', () => {
  const run = replay((raw) => !raw.includes('"isReplay":true'));
  expect(run.echoes).toEqual([]);
  expect(run.end).toEqual({ fromSend: true, unconsumed: true });
  expect(run.settling).toBe(true);
  expect(turnProvenance.hasUnconsumed(run.t)).toBe(true);
});
