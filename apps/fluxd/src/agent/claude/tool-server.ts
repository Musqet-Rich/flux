import type { AgentTools } from '../agent.ts';
import { record } from '../record.ts';
import { undocumented } from './undocumented.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ToolServer {
  // Takes a `control_request`. Gives back whether it was for these tools, and then it is answered.
  readonly asked: (message: Message) => boolean;
}

const { asked: askedIn, answer, always, callIn } = undocumented.toolServer;

interface Given {
  readonly tools: AgentTools;
  readonly isOfSubagent: (call: unknown) => boolean;
}

// The newest that this was written for. Claude names the one it wants, and gets that.
const protocol = '2025-11-25';
const noMethod = { code: -32_601, message: 'method not found' };

const hello = ({ protocolVersion: wanted }: Message): object => ({
  protocolVersion: typeof wanted === 'string' ? wanted : protocol,
  capabilities: { tools: {} },
  serverInfo: { name: 'flux', version: '1' },
});

const listOf = ({ list }: AgentTools): object => ({
  tools: list.map(({ name, about, input }) => ({
    name,
    description: about,
    inputSchema: input,
    ...always,
  })),
});

const call = async ({ tools, isOfSubagent }: Given, params: Message): Promise<object> => {
  const { name, arguments: input } = params;
  const id = callIn(params);
  const { text, failed } = await tools.call(
    String(name),
    input,
    isOfSubagent(id),
    typeof id === 'string' ? id : undefined,
  );
  return { content: [{ type: 'text', text }], ...(failed && { isError: true }) };
};

// The little of the Model Context Protocol that tools need.
const answerTo = async (
  given: Given,
  { method, params: sent }: Message,
): Promise<{ result: object } | { error: object }> => {
  const params = record(sent);
  if (method === 'initialize') return { result: hello(params) };
  if (method === 'tools/list') return { result: listOf(given.tools) };
  if (method === 'tools/call') return { result: await call(given, params) };
  // A notice wants no answer, but the request that brought it does.
  const isKnown = method === 'ping' || String(method).startsWith('notifications/');
  return isKnown ? { result: {} } : { error: noMethod };
};

// The tools that fluxd gives to one running Claude, over the stream it has with that process
// anyway.
export const toolServer = (
  write: (message: object) => void,
  tools: AgentTools | undefined,
  // Whether a subagent made this tool call.
  isOfSubagent: Given['isOfSubagent'] = () => false,
): ToolServer => {
  const respond = async (id: unknown, message: Message, given: Given): Promise<void> => {
    const said = {
      jsonrpc: '2.0',
      id: message['id'] ?? 0,
      ...(await answerTo(given, message)),
    };
    write({
      type: 'control_response',
      response: { subtype: 'success', request_id: id, response: answer(said) },
    });
  };
  return {
    asked: ({ request_id: id, request }) => {
      const message = askedIn(record(request));
      if (!tools || !message) return false;
      void respond(id, message, { tools, isOfSubagent });
      return true;
    },
  };
};
