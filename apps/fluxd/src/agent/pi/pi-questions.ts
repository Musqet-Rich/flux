import type { AgentTools } from '../agent.ts';
import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';
import { fluxToolsFile } from './flux-tools-file.ts';

type Message = Readonly<Record<string, unknown>>;

// Pi waits for an answer to these. The rest only shows something.
const waits = new Set(['select', 'confirm', 'input', 'editor']);

// Takes what an extension asks. A tool of Flux gets its answer. What an extension of the person asks
// has nobody to answer it, and Pi would wait for good, so it hears that the person closed it.
export const piQuestions =
  (write: (message: object) => void, tools: AgentTools | undefined) =>
  async ({ id, method, title, placeholder }: Message): Promise<void> => {
    if (typeof id !== 'string' || !waits.has(String(method))) return;
    const answer = (more: object): void => {
      write({ type: 'extension_ui_response', id, ...more });
    };
    const { tool, input } = record(parseJson(String(placeholder)));
    if (tools && method === 'input' && title === fluxToolsFile.title && typeof tool === 'string') {
      answer({ value: JSON.stringify(await tools.call(tool, input)) });
    } else {
      answer({ cancelled: true });
    }
  };
