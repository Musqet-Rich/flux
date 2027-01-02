import type { OfferedModel } from '@flux/protocol';

import { cutText } from '../../cut-text.ts';
import type { AccountUsed, AgentMessage, AgentOffers, PartUsed } from '../agent.ts';
import { list } from '../list.ts';
import { record } from '../record.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ControlRequest {
  readonly subtype: string;
  readonly [more: string]: unknown;
}

// What the agent sees the tools of Flux under.
const flux = 'flux';

// These begin a new session inside the running one, under another id, and Flux would lose sight
// of it. With a space in front Claude reads it as plain text. Every other command works as usual.
const startsAnew = /^\/(?:clear|reset|new)(?!\S)/iu;

// It ends up in an entry that has to be small, and that this box writes before any other.
const most = { models: 40, efforts: 10, name: 200, about: 300 };
const isName = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= most.name;

const modelIn = (one: unknown): OfferedModel[] => {
  const {
    value: id,
    displayName: name,
    description: about,
    resolvedModel: runs,
    supportedEffortLevels: efforts,
  } = record(one);
  if (!isName(id)) return [];
  return [
    {
      id,
      name: isName(name) ? name : id,
      ...(typeof about === 'string' && about !== '' && { about: cutText(about, most.about) }),
      ...(isName(runs) && { runs }),
      efforts: list(efforts)
        .filter((effort) => isName(effort))
        .slice(0, most.efforts),
    },
  ];
};

// It has the part as 0 to 1 and the time in seconds. What makes no sense is not known. Above 1 is
// all of it: so it comes when the last answer went over the limit, and with extra usage that is paid for.
const partIn = (one: unknown): PartUsed | undefined => {
  const { utilization: part, resetsAt } = record(one);
  if (typeof part !== 'number' || !(part >= 0)) return undefined;
  if (typeof resetsAt !== 'number') return undefined;
  // 0.29 times 100 is a little less than 29.
  return { percent: Math.round(Math.min(part, 1) * 1000) / 10, resets: resetsAt * 1000 };
};

// How the documentation has a message with pictures: the words first. Without any it stays as it was.
const contentOf = (text: string, pictures: NonNullable<AgentMessage['pictures']>): unknown => {
  if (pictures.length === 0) return text;
  const shown = pictures.map(({ kind, bytes }) => ({
    type: 'image',
    source: { type: 'base64', media_type: `image/${kind}`, data: bytes.toString('base64') },
  }));
  return [{ type: 'text', text }, ...shown];
};

// Every part of Claude's own protocol that Flux depends on and Anthropic does not document is
// named here and nowhere else. Each was seen to work on the versions Flux is tested with, and may
// change in any release: the contract tests are what notices.

export const undocumented = {
  // Claude compacts this far below the window it is given. What it says itself goes before this.
  belowWindow: 33_000,

  // Makes Claude ask its permission questions on the same stream, as `control_request`.
  askOnStream: ['--permission-prompt-tool', 'stdio'],

  // What `claude auth login` says on its output when that is no terminal. Tried with 2.1.358.
  logIn: { asks: /Paste code here/u, asksAgain: /full code/u },

  // As root Claude does not start with everything allowed, unless this is set to 1.
  rootMay: 'IS_SANDBOX',

  // Tools that fluxd has, for this process alone: Claude asks for them on the same stream, as
  // `control_request`, so there is no address, no key and no other program. Only the name is on the
  // command line. Given there it wins over a server of the same name that a repo brings, which it
  // would not if `initialize` alone named it. All other servers stay as they are.
  toolServer: {
    option: `--mcp-config=${JSON.stringify({ mcpServers: { [flux]: { type: 'sdk', name: flux } } })}`,
    // What it asks is a message of the Model Context Protocol. Nothing if this is another request.
    asked: (request: Message): Message | undefined =>
      request['subtype'] === 'mcp_message' && request['server_name'] === flux
        ? record(request['message'])
        : undefined,
    // The tool call that it asks this for, by the id that the stream has it under as well.
    callIn: (params: Message): unknown => record(params['_meta'])['claudecode/toolUseId'],
    answer: (message: object): object => ({ mcp_response: message }),
    // Otherwise it may tell the model only that there is such a tool, which then has to look it up.
    always: { _meta: { 'anthropic/alwaysLoad': true } },
  },

  // Moments at which it asks fluxd, on the same stream and as `control_request`, and waits for the answer.
  // Unlike a hook in a settings file this needs no other program, and a person's or a repo's
  // `disableAllHooks` does not turn it off.
  hooks: {
    // The moment is also the id that it is asked by.
    named: (events: readonly string[]): object =>
      Object.fromEntries(
        events.map((event) => [
          event,
          // In seconds, and longer than fluxd takes at most.
          [{ matcher: null, hookCallbackIds: [event], timeout: 30 }],
        ]),
      ),
    // Nothing if this is another request.
    asked: (request: Message): { readonly event: unknown; readonly input: Message } | undefined =>
      request['subtype'] === 'hook_callback'
        ? { event: request['callback_id'], input: record(request['input']) }
        : undefined,
    // In UTF-16 units, as `length` counts: an emoji is two. Of a longer text the model gets the
    // beginning, and the path of a file.
    most: 10_000,
    answers: {
      SessionStart: (words: string): object => ({
        hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: words },
      }),
      // It goes on in the same turn, with these words before it.
      Stop: (words: string): object => ({ decision: 'block', reason: words }),
    },
  },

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
  userMessage: (id: string, text: string, pictures: AgentMessage['pictures'] = []): object => ({
    type: 'user',
    message: {
      role: 'user',
      content: contentOf(startsAnew.test(text) ? ` ${text}` : text, pictures),
    },
    parent_tool_use_id: null,
    uuid: id,
    priority: 'next',
  }),

  requests: {
    // Has to be the first. A version that knows nothing of hooks should leave
    // them out: not tried with one older than 2.1.355.
    initialize: (hooks: readonly string[] = []): ControlRequest => ({
      subtype: 'initialize',
      ...(hooks.length > 0 && { hooks: undocumented.hooks.named(hooks) }),
    }),
    interrupt: (): ControlRequest => ({ subtype: 'interrupt' }),
    cancel: (id: string): ControlRequest => ({ subtype: 'cancel_async_message', message_uuid: id }),
    setModel: (model: string): ControlRequest => ({ subtype: 'set_model', model }),
    // `null` is back to its own.
    setEffort: (effort: string | null): ControlRequest => ({
      subtype: 'apply_flag_settings',
      settings: { effortLevel: effort },
    }),
    stopBackground: (id: string): ControlRequest => ({ subtype: 'stop_task', task_id: id }),
    contextSize: (): ControlRequest => ({ subtype: 'get_context_usage', detail: 'summary' }),
    // Without `skip_behaviors` it reads through old histories first, which can take long.
    usage: (): ControlRequest => ({ subtype: 'get_usage', skip_behaviors: true }),
    // A notice of the Model Context Protocol. It then asks for the list again before its next request,
    // though the server did not say that it sends such notices. It gets the new ones by that, and keeps
    // those that are gone. Tried with 2.1.358.
    toolsChanged: (): ControlRequest => ({
      subtype: 'mcp_message',
      server_name: flux,
      message: { jsonrpc: '2.0', method: 'notifications/tools/list_changed' },
    }),
  },

  // What the answer to `initialize` lists. `set_model` takes one of these without asking anybody, and
  // for any other it sends a request to the model.
  offersIn: (answer: Message): AgentOffers => {
    const { claude_code_version: version } = answer;
    const models = list(answer['models'])
      .slice(0, most.models)
      .flatMap((one) => modelIn(one));
    return {
      ...(isName(version) && version.length <= 64 && { version }),
      models: models.filter(({ id }, at) => models.findIndex((one) => one.id === id) === at),
    };
  },

  // The totals in the answer to `requests.usage`, in the form a `result` has them.
  totalsIn: (answer: Message): unknown => record(answer['session'])['model_usage'],

  // How much of a subscription is used, in the `rate_limit_info` of a `rate_limit_event`. It passes on
  // what came with the last answer of the server, when that has changed, and with the first one of each
  // process. Never for a key. The answer to `requests.usage` has such numbers too, but it gives kept ones
  // of any age when the server does not answer, and does not say so.
  usedIn: (info: Message): AccountUsed | undefined => {
    const { five_hour: short, seven_day: long } = record(info['unifiedWindows']);
    const [fiveHour, weekly] = [partIn(short), partIn(long)];
    if (!fiveHour && !weekly) return undefined;
    return { ...(fiveHour && { fiveHour }), ...(weekly && { weekly }) };
  },

  // How far Claude is with a message it was given. `cancelled` is also said of one that was read,
  // when its turn failed or was stopped.
  lifecycle: (message: Message): { readonly id: unknown; readonly state: unknown } => ({
    id: message['command_uuid'],
    state: message['state'],
  }),

  // The messages a turn answered, by the ids they were given with.
  answeredBy: (result: Message): readonly unknown[] => list(result['user_message_uuids']),

  // Whether it answered an order by itself, such as `/cost` or `/compact`. By numbers, as the names of
  // such orders change with any release.
  askedNoModel: (result: Message): boolean =>
    result['num_turns'] === 0 && result['duration_api_ms'] === 0,

  // A pull request that it opened, or opened again. Said once, right after it was done. It says the
  // same of one that it only wrote to, changed, merged or closed, which may be anybody's.
  published: ({ url, action }: Message): { address: string; again?: true } | undefined => {
    if (typeof url !== 'string') return undefined;
    if (action === 'created') return { address: url };
    return action === 'reopened' ? { address: url, again: true } : undefined;
  },

  // The sizes before and after, once a compaction is done.
  compacted: (
    message: Message,
  ): { readonly before: number; readonly after: number } | undefined => {
    const { pre_tokens: before, post_tokens: after } = record(message['compact_metadata']);
    return typeof before === 'number' && typeof after === 'number' ? { before, after } : undefined;
  },
};
