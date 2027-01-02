import type { AgentEvent, ModelUsage } from '../../src/agent/agent.ts';
import { letters } from './letters.ts';

const below = ({ within }: { readonly within?: string }): string =>
  within === undefined ? '' : 'within ';

// `cost`: per version, as prices change. Only that there is one, and whether it was a guess.
const usageAsText = (one: ModelUsage): string =>
  [
    ` in=${one.input} read=${one.cacheRead} write=${one.cacheWrite5m}+${one.cacheWrite1h}`,
    `out=${one.output} cost=${one.cost?.toFixed(6)}${one.costIsGuess === true ? ' guessed' : ''}`,
  ].join(' ');

const endAsText = (event: AgentEvent & { kind: 'turn-ended' }): string => {
  const how = 'why' in event ? `${event.how} ${event.why}` : event.how;
  const used = event.usage.map((one) => usageAsText(one)).join('');
  const until = 'resetsAt' in event ? ` until ${event.resetsAt}` : '';
  return `${how} [${event.answered.map((id) => letters.of(id)).join(' ')}]${used} files=${event.files}${until}${event.isOwnOrder === true ? ' by itself' : ''}`;
};

// The first words of an output are enough, and the rest can differ each time. `calls`: the tool
// calls told so far.
const asText = (event: AgentEvent, calls: ReadonlySet<string>): string => {
  switch (event.kind) {
    case 'message':
      return `${letters.of(event.id)} ${event.state}`;
    case 'turn-opened':
      return `turn-opened ${event.by}`;
    case 'model':
      // `sonnet` is another one with each version, but always one of that name.
      return `model ${/sonnet|haiku/u.exec(event.model)?.[0] ?? event.model}`;
    case 'text':
      return `${below(event)}text: ${event.text}`;
    case 'tool-started':
      return `${below(event)}tool-started ${event.tool}`;
    case 'permission-asked':
      return `permission-asked ${event.tool}${calls.has(event.id) ? '' : ' at no call'}`;
    case 'tool-ended':
      return `${below(event)}tool-ended${event.failed ? ' failed' : ''}: ${event.output.split(/\n| with ID| \(| It is model/u)[0] ?? ''}`;
    case 'background':
      return `background [${event.work.map(({ description }) => description).join(', ')}]`;
    case 'published':
      return `published${event.again === true ? ' again' : ''} ${event.address}`;
    case 'account-used':
      // When it begins anew is another time with each recording.
      return `account-used ${event.fiveHour?.percent} ${event.weekly?.percent}`;
    case 'exited':
      return `exited ${event.how} ${event.reason}`;
    case 'turn-ended':
      return endAsText(event);
    case 'answering':
    case 'text-part':
    case 'compacted':
      break;
  }
  return event.kind;
};

// What was seen of one process, a line for each event.
export const told = (events: readonly AgentEvent[]): string[] => {
  const calls = new Set(
    events.flatMap((event) => (event.kind === 'tool-started' ? [event.id] : [])),
  );
  return (
    events
      .filter(({ kind }) => kind !== 'text-part' && kind !== 'answering')
      .map((event) => asText(event, calls))
      // Some versions try another model after an error, and others try it more than once.
      .filter((text, at, all) => !text.startsWith('model ') || all[at - 1] !== text)
  );
};
