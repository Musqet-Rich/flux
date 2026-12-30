import type { AgentTool } from '../agent.ts';

// What Pi loads to have the tools of Flux. Each asks fluxd over the lines that Pi exchanges with it
// anyway, as a question to the person. So only this process can use them, and nothing listens.
export const fluxToolsFile = {
  title: 'flux',
  text: (tools: readonly AgentTool[]): string => `const tools = ${JSON.stringify(tools)};

// To Pi, a tool that throws has failed, and the text is what the agent reads.
class NotDone extends Error {}

export default (pi) => {
  for (const { name, about, input } of tools) {
    pi.registerTool({
      name,
      label: name,
      description: about,
      parameters: input,
      execute: async (call, given, signal, update, context) => {
        const asked = JSON.stringify({ tool: name, input: given });
        const said = await context.ui.input('${fluxToolsFile.title}', asked, { signal });
        if (said === undefined) throw new NotDone('Flux did not answer.');
        const { text, failed } = JSON.parse(said);
        if (failed) throw new NotDone(text);
        return { content: [{ type: 'text', text }], details: {} };
      },
    });
  }
};
`,
};
