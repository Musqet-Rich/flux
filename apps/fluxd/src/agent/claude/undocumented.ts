import { list } from './list.ts';
import { record } from './record.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ControlRequest {
  readonly subtype: string;
  readonly [more: string]: unknown;
}

// These begin a new session inside the running one, under another id, and Flux would lose sight
// of it. With a space in front Claude reads it as plain text. Every other command works as usual.
const startsAnew = /^\/(?:clear|reset|new)(?!\S)/iu;

// Every part of Claude's own protocol that Flux depends on and Anthropic does not document is
// named here and nowhere else. Each was seen to work on the versions Flux is tested with, and may
// change in any release: the contract tests are what notices.

export const undocumented = {
  // Makes Claude ask its permission questions on the same stream, as `control_request`.
  askOnStream: ['--permission-prompt-tool', 'stdio'],

  // As root Claude does not start with everything allowed, unless this is set to 1.
  rootMay: 'IS_SANDBOX',

  // Which messages a row of a history shows as read. Messages that waited together open one turn
  // and leave one row: the last one's id is the row's, the others are in `mergedSendUuids`. A
  // message read in the middle of a turn is an attachment. A `queue-operation` row also names
  // messages, but only as handed over, which is not read.
  readIn: (row: unknown): readonly string[] => {
    const { type, uuid, mergedSendUuids, attachment } = record(row);
    const { type: kind, source_uuid: source } = record(attachment);
    const found = [
      ...(type === 'user' ? [uuid, ...list(mergedSendUuids)] : []),
      ...(kind === 'queued_command' ? [source] : []),
    ];
    return found.filter((id) => typeof id === 'string');
  },

  // `next`: read at the next step of a running turn, not after it.
  userMessage: (id: string, text: string): object => ({
    type: 'user',
    message: { role: 'user', content: startsAnew.test(text) ? ` ${text}` : text },
    parent_tool_use_id: null,
    uuid: id,
    priority: 'next',
  }),

  requests: {
    // Has to be the first.
    initialize: (): ControlRequest => ({ subtype: 'initialize' }),
    interrupt: (): ControlRequest => ({ subtype: 'interrupt' }),
    cancel: (id: string): ControlRequest => ({ subtype: 'cancel_async_message', message_uuid: id }),
    setModel: (model: string): ControlRequest => ({ subtype: 'set_model', model }),
    setEffort: (effort: string): ControlRequest => ({
      subtype: 'apply_flag_settings',
      settings: { effortLevel: effort },
    }),
    stopBackground: (id: string): ControlRequest => ({ subtype: 'stop_task', task_id: id }),
    contextSize: (): ControlRequest => ({ subtype: 'get_context_usage', detail: 'summary' }),
    // Without `skip_behaviors` it reads through old histories first, which can take long.
    usage: (): ControlRequest => ({ subtype: 'get_usage', skip_behaviors: true }),
  },

  // The totals in the answer to `requests.usage`, in the form a `result` has them.
  totalsIn: (answer: Message): unknown => record(answer['session'])['model_usage'],

  // How far Claude is with a message it was given. `cancelled` is also said of one that was read,
  // when its turn failed or was stopped.
  lifecycle: (message: Message): { readonly id: unknown; readonly state: unknown } => ({
    id: message['command_uuid'],
    state: message['state'],
  }),

  // The messages a turn answered, by the ids they were given with.
  answeredBy: (result: Message): readonly unknown[] => list(result['user_message_uuids']),

  // The sizes before and after, once a compaction is done.
  compacted: (
    message: Message,
  ): { readonly before: number; readonly after: number } | undefined => {
    const { pre_tokens: before, post_tokens: after } = record(message['compact_metadata']);
    return typeof before === 'number' && typeof after === 'number' ? { before, after } : undefined;
  },
};
