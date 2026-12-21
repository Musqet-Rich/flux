import type { ChoicesPayload } from '@flux/protocol';
import { guards, operatorPayloads } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { Control } from './mcp-control.ts';

// `flux_choices` and `flux_push` (ADR 0063 § 3): a top-level session's optional calls to the
// operator, whose reply is its message to them. One definition and one call per tool for every
// harness: flux-mcp.ts serves them to Claude and opencode, and pi/flux-pi-extension.ts registers
// the same names, descriptions and schemas. They are listed only for a session with no manager
// (the inverse of flux_report, report-tool.ts), and the daemon checks again at the call
// (operator-call.ts), since a session can be moved into the tree while its agent runs.
// Neither is ever needed at a turn's end.

const { isRecord, isString, isArrayOf } = guards;
const { limits } = operatorPayloads;

const choices = {
  name: 'flux_choices' as const,
  description: `Optional: offer the operator quick-reply buttons for the question in your reply this turn. Ask the question in your reply as usual; the free-text box stays open beside the buttons, and they go when the operator answers. Calling it again in the same turn replaces them. 1 to ${limits.options} options, each at most ${limits.optionLength} characters.`,
  inputSchema: {
    type: 'object',
    properties: {
      options: {
        type: 'array',
        items: { type: 'string' },
        description: 'The short answers to offer, in the order to show them.',
      },
    },
    required: ['options'],
  },
};

const push = {
  name: 'flux_push' as const,
  description:
    "Ring the operator's phone. For emergencies only, when you need the operator now and a reply on the feed is not enough; put the detail in your reply as well. At most one per 5 minutes; in quiet hours it is held and rings when they end.",
  inputSchema: {
    type: 'object',
    properties: {
      text: {
        type: 'string',
        description: `What the operator needs to know, in a sentence; at most ${limits.pushLength} characters.`,
      },
    },
    required: ['text'],
  },
};

const definitions = [choices, push];
type OperatorToolName = (typeof definitions)[number]['name'];
const names: ReadonlySet<string> = new Set(definitions.map((d) => d.name));

// The agent's arguments, checked here by the box's own rules (operator-payloads.ts), so a bad
// call is the agent's error, named, before it reaches the daemon.
const parseChoices = (args: unknown): ChoicesPayload => {
  const options = isRecord(args) ? args['options'] : undefined;
  if (!isArrayOf(options, isString) || !operatorPayloads.typedChoices({ options })) {
    throw new DaemonError(
      'bad_params',
      `options must be 1 to ${limits.options} different answers, each at most ${limits.optionLength} characters`,
    );
  }
  return { options };
};

const parsePush = (args: unknown): string => {
  const text = isRecord(args) ? args['text'] : undefined;
  if (!isString(text) || !operatorPayloads.typedPush({ text })) {
    throw new DaemonError(
      'bad_params',
      `text is required, at most ${limits.pushLength} characters; put the detail in your reply`,
    );
  }
  return text;
};

// What the agent reads back: whether its push rang, waits for quiet hours, or went to the feed
// only, and why.
const pushed = (result: unknown): string => {
  if (isRecord(result) && result['pushed'] === false) {
    return 'Not pushed: this session already pushed in the last 5 minutes, or the operator has pushes off. It is on the feed.';
  }
  if (isRecord(result) && result['held'] === true) {
    return 'Held for quiet hours; it will ring when they end, and it is on the feed.';
  }
  return 'Pushed.';
};

const call =
  (control: Control, session: string) =>
  async (name: OperatorToolName, args: unknown): Promise<string> => {
    if (name === 'flux_choices') {
      await control({ type: 'choices', session, ...parseChoices(args) });
      return 'Choices shown.';
    }
    return pushed(await control({ type: 'push', session, text: parsePush(args) }));
  };

const isName = (name: unknown): name is OperatorToolName => isString(name) && names.has(name);

export const operatorTools: {
  definitions: typeof definitions;
  isName: typeof isName;
  parseChoices: typeof parseChoices;
  parsePush: typeof parsePush;
  call: typeof call;
} = { definitions, isName, parseChoices, parsePush, call };
