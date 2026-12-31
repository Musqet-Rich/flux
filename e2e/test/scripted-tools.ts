import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

import type { ScriptedHistory } from './scripted-history.ts';
import type { Order } from './scripted-orders.ts';

// What a tool of Flux said.
export interface ToolAnswer {
  readonly mcp_response: {
    readonly result: { readonly content: readonly { text: string }[]; readonly isError?: boolean };
  };
}

interface Parts {
  say: (message: object) => void;
  // One part of an answer of the agent.
  said: (part: object) => void;
  history: Pick<ScriptedHistory, 'remember' | 'answers' | 'read'>;
}

export interface ScriptedTools {
  // Calls a tool of Flux, and gives its words.
  call: (tool: string, input: object) => Promise<string>;
  // Does this with the tools of Flux. Gives what the agent has to say of it, if something was refused.
  carryOut: (order: Order) => Promise<string | undefined>;
  // Takes the answer to a request.
  answered: (request: string, answer: ToolAnswer) => void;
}

const refused = /^Nothing was|not sent/u;

// The tools of Flux as the real one uses them: over the stream, as in `flux-tool.jsonl` of the
// fixtures, one after the other.
const caller = ({ say, said, history }: Parts): Pick<ScriptedTools, 'call' | 'answered'> => {
  const asked = new Map<string, (answer: ToolAnswer) => void>();
  return {
    call: async (tool, input) => {
      // Flux does an order once for each of these, also when it was started again.
      const id = `toolu_${randomUUID()}`;
      said({ type: 'tool_use', id, name: `mcp__flux__${tool}`, input });
      const { promise, resolve } = Promise.withResolvers<ToolAnswer>();
      asked.set(id, resolve);
      const params = { name: tool, arguments: input, _meta: { 'claudecode/toolUseId': id } };
      const message = { method: 'tools/call', params, jsonrpc: '2.0', id: asked.size };
      const request = { subtype: 'mcp_message', server_name: 'flux', message };
      say({ type: 'control_request', request_id: id, request });
      const { content, isError } = (await promise).mcp_response.result;
      const result = { tool_use_id: id, type: 'tool_result', content, is_error: isError === true };
      const answer = { type: 'user', message: { role: 'user', content: [result] } };
      say({ ...answer, parent_tool_use_id: null });
      history.remember({ ...answer, uuid: randomUUID() });
      return content.map(({ text }) => text).join('\n');
    },
    answered: (request, answer) => {
      asked.get(request)?.(answer);
    },
  };
};

type Does = Record<Order['does'], (order: Order) => Promise<string>>;
const nothing = Promise.resolve('');

const doer = (call: ScriptedTools['call'], { say, history }: Parts): Does => {
  // By the title, as `flux_open` or `flux_read` said it, or Flux as this one took over.
  const idOf = (title: string): string => {
    const known = `(?:Opened the|Lead|Builder)[^\n"]* "${title}"(?:. Its id is|, id) (?<id>[\\w-]+)`;
    const heard = [...history.answers(), ...history.read()];
    const [, id] = heard.flatMap((text) => new RegExp(known, 'u').exec(text) ?? []);
    if (id === undefined) throw new TypeError(`it knows no "${title}"`);
    return id;
  };
  return {
    open: ({ about, text }) => {
      const [title, repo] = about.split(', in ');
      return call('flux_open', { title, message: text, ...(repo !== undefined && { repo }) });
    },
    // In its own file, that its card names first.
    note: ({ text }) => {
      const [, path] = /file `(?<path>[^`]+\.md)`/u.exec(history.read().join('\n')) ?? [];
      writeFileSync(path ?? '', text);
      return nothing;
    },
    tell: ({ about, text }) =>
      call('flux_send', { to: about === 'all' ? 'all' : idOf(about), message: text }),
    report: ({ about, text }) => {
      const [kind, needs] = about.split(', ');
      return call('flux_report', { kind, needs, status: text });
    },
    read: () => call('flux_read', {}),
    settle: ({ about }) => call('flux_update', { session: idOf(about), close: true }),
    // Not a tool: the real one says so by itself, once it has opened a pull request.
    publish: ({ about }) => {
      say({ type: 'system', subtype: 'code_change_published', action: 'created', url: about });
      return nothing;
    },
    // Only once that has happened.
    'when woken': () => nothing,
  };
};

export const scriptedTools = (parts: Parts): ScriptedTools => {
  const { call, answered } = caller(parts);
  const does = doer(call, parts);
  return {
    call,
    answered,
    carryOut: async (order) => {
      const words = await does[order.does](order);
      return refused.test(words) ? words : undefined;
    },
  };
};
