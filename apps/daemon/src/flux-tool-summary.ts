import { guards } from '@flux/protocol';

// The timeline's one-line start summary for the operator tools (operator-tools.ts) under pi and
// opencode, whose own summaries (pi/pi-tool-summary.ts, opencode/opencode-tool-summary.ts) see
// them like any other tool: `choices: a / b` for flux_choices, `push: …` for flux_push. Null for
// any other name. The caller clips it. opencode names an MCP tool `<server>_<tool>`, so the Flux
// server's arrive there as `flux_flux_push`; either spelling is read.

const { isArrayOf, isRecord, isString } = guards;

const start = (called: string, input: unknown): string | null => {
  const name = called.startsWith('flux_flux_') ? called.slice('flux_'.length) : called;
  const args = isRecord(input) ? input : {};
  if (name === 'flux_choices') {
    const options = isArrayOf(args['options'], isString) ? args['options'] : [];
    return `choices: ${options.join(' / ')}`;
  }
  if (name === 'flux_push') return `push: ${isString(args['text']) ? args['text'] : ''}`;
  return null;
};

export const fluxToolSummary: { start: typeof start } = { start };
