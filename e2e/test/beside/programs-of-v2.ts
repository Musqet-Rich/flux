import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { V2Files } from './load-v2.ts';

// Its own agent for tests, which plays a recording. The first in each folder leaves a program behind, as
// one that serves pages would be, and writes a file. As the real one it keeps a record of each session.
const agentOf = async (files: V2Files, programs: string): Promise<string> => {
  const agent = join(programs, 'claude-of-v2');
  const text = `#!/bin/sh
printf 'hi there\\n' > greeting.txt
mkdir -p "$HOME/.claude/projects/of-v2"
printf '{"type":"user"}\\n' >> "$HOME/.claude/projects/of-v2/$(basename "$PWD").jsonl"
export FLUX_FAKE_FIXTURE='${files.recording}' FLUX_FAKE_BACKGROUND_FILE="$PWD/left.pid"
exec '${process.execPath}' '${files.agent}'
`;
  await writeFile(agent, text, { mode: 0o755 });
  return agent;
};

// The programs that V2 finds first: its agent, and a `gh` that does nothing.
export const programsOfV2 = async (
  box: string,
  files: V2Files,
): Promise<{ folder: string; agent: string }> => {
  const folder = join(box, 'programs-of-v2');
  await mkdir(folder);
  // The real one could be on the PATH of the runner, and it reaches GitHub by itself.
  await writeFile(join(folder, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  return { folder, agent: await agentOf(files, folder) };
};
