import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface SmallPi {
  // What it says to `--version`, and whether it ends well after it.
  readonly version?: string;
  readonly code?: number;
  // The one request that it does not know.
  readonly lacks?: string;
  // How it says so.
  readonly says?: string;
}

// Writes a program that answers what Pi was recorded to answer with no model set up, and nothing else.
// It notes what it was started with in a file beside it.
export const smallPi = async (folder: string, pi: SmallPi = {}): Promise<string> => {
  const { version = '1.12.0', code = 0, lacks = '', says = `Unknown command: ${lacks}` } = pi;
  const program = join(folder, 'pi');
  const text = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const args = process.argv.slice(2);
const { HOME, PI_CODING_AGENT_DIR, SECRET } = process.env;
const env = { HOME, PI_CODING_AGENT_DIR, SECRET };
appendFileSync(__filename + '.started', JSON.stringify({ args, env, cwd: process.cwd() }) + '\\n');
if (args[0] === '--version') {
  console.log(${JSON.stringify(version)});
  process.exit(${String(code)});
}
const data = {
  get_state: { model: { provider: 'unknown', id: 'unknown' }, thinkingLevel: 'off' },
  get_available_models: { models: [] },
  clear_queue: { steering: [], followUp: [] },
};
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, type } = JSON.parse(line);
  const rest = type === ${JSON.stringify(lacks)}
    ? { success: false, error: ${JSON.stringify(says)} }
    : { success: true, data: data[type] };
  console.log(JSON.stringify({ id, type: 'response', command: type, ...rest }));
});
`;
  await writeFile(program, text, { mode: 0o755 });
  return program;
};
