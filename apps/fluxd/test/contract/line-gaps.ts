import type { AgentEvent } from '../../src/agent/agent.ts';
import { list } from '../../src/agent/claude/list.ts';
import { record } from '../../src/agent/claude/record.ts';
import { letters } from './letters.ts';
import { readRows } from './read-rows.ts';
import { recordingFiles } from './recording-files.ts';

const sameAsBefore = (one: unknown, at: number, all: readonly unknown[]): boolean =>
  one === all[at - 1];

// What Claude Code can tell in two ways, looked at in the lines themselves: the events are right
// as long as one of the two is left. `recording`: see `recordingFiles`.
export const lineGaps = (
  recording: string,
  resumed: boolean,
  events: readonly AgentEvent[],
): readonly string[] => {
  const lines = readRows(recordingFiles(recording, resumed).said)
    .filter(({ dir }) => dir === 'out')
    .map(({ line }) => line);
  const named = lines
    .filter(({ type }) => type === 'result')
    .map((line) => list(line['user_message_uuids']).filter((id) => letters.has(id)))
    .filter((ids) => ids.length > 0);
  const answered = events
    .flatMap((event) => (event.kind === 'turn-ended' ? [event.answered] : []))
    .filter((ids) => ids.length > 0);
  const using = lines
    .filter(({ subtype }) => subtype === 'init' || subtype === 'model_fallback')
    .map((line) => (line['subtype'] === 'init' ? line['model'] : line['fallback_model']))
    .filter((model, at, all) => !sameAsBefore(model, at, all));
  const told = events
    .flatMap((event) => (event.kind === 'model' ? [event.model] : []))
    .filter((model, at, all) => !sameAsBefore(model, at, all));
  const limits = lines.map((line) => record(line['rate_limit_info'])['status'] === 'rejected');
  const ends = lines.map((line) => line['api_error'] === 'usage_limit_reached');
  return [
    ...(limits.includes(true) === ends.includes(true) ? [] : ['a limit that was reached']),
    ...(JSON.stringify(named) === JSON.stringify(answered) ? [] : ['a result and its messages']),
    ...(JSON.stringify(using) === JSON.stringify(told) ? [] : ['the model in use']),
  ];
};
