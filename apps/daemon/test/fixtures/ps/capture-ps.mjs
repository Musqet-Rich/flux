// Captures the process table the registry reads (ADR 0063 § 14.1, src/processes/ps-table.ts)
// while two real `claude` sessions run, each spawned the way the daemon spawns one (its own
// process group, `FLUX_SESSION` in its environment, a Flux MCP server from this package's entry),
// with this script standing in for the daemon. Each session backgrounds a job with `nohup … &`
// (reparented to pid 1 once its shell exits) and then runs a foreground `sleep`, an Apple
// platform binary whose environment `ps` cannot read on macOS. One more job is started with no
// marker and left orphaned, a process the registry must not list. Fixtures are captured, never
// hand-edited (engineering.md § Testing). The capture keeps the rows of the two sessions' trees,
// of every process marked with either session, of that unmarked job and of pid 1; of each
// environment it keeps only the `FLUX_` variables (the rest is the capturing user's own), and
// the outputs then go through the scrub.
// Usage: node capture-ps.mjs <outDir> (CAPTURE_DEBUG=1 shows the agents' stdout)
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fluxMcpEntry } from '../../../src/flux-mcp-entry.ts';
import { psTable } from '../../../src/processes/ps-table.ts';

const [outDir = '.'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), 'flux-capture-'));
const sessions = { a: randomUUID(), b: randomUUID() };
const jobs = { a: 'setTimeout(() => {}, 120000)', b: 'setTimeout(() => {}, 120001)' };

const prompt = (job) =>
  [
    'Run exactly these two Bash commands, one call each, in this order, then reply "done":',
    `1. nohup node -e "${job}" > /dev/null 2>&1 &`,
    '2. sleep 45',
  ].join('\n');

const agent = (name) => {
  const session = sessions[name];
  const config = join(scratch, `${name}.mcp.json`);
  const env = { FLUX_CONTROL_SOCKET: join(scratch, 'none.sock'), FLUX_SESSION: session };
  const server = { command: process.execPath, args: [fluxMcpEntry()], env };
  writeFileSync(config, JSON.stringify({ mcpServers: { flux: server } }));
  const args = [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--dangerously-skip-permissions',
    '--model',
    'claude-haiku-4-5',
    '--setting-sources',
    'project',
    '--strict-mcp-config',
    '--mcp-config',
    config,
    '--no-session-persistence',
  ];
  const child = spawn(process.env.FLUX_CLAUDE ?? 'claude', args, {
    cwd: scratch,
    stdio: ['pipe', process.env.CAPTURE_DEBUG === undefined ? 'ignore' : 'inherit', 'ignore'],
    detached: true,
    env: {
      ...process.env,
      FLUX_SESSION: session,
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      MAX_THINKING_TOKENS: '0',
    },
  });
  const message = { type: 'user', message: { role: 'user', content: prompt(jobs[name]) } };
  child.stdin.write(`${JSON.stringify(message)}\n`);
  return child;
};

const children = { a: agent('a'), b: agent('b') };

// The unmarked orphan: a shell that backgrounds the job and exits at once.
const { FLUX_SESSION: _drop, ...plain } = process.env;
spawn('/bin/sh', ['-c', `node -e "setTimeout(() => {}, 120002)" > /dev/null 2>&1 &`], {
  env: plain,
  detached: true,
  stdio: 'ignore',
}).unref();

const ready = async () => {
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    const { rows, markers } = await psTable.sample();
    const found = (name) =>
      rows.some(
        (r) =>
          r.ppid === 1 && markers.get(r.pid) === sessions[name] && r.command.includes(jobs[name]),
      ) && rows.some((r) => r.command === 'sleep 45' && r.pgid !== r.pid);
    if (found('a') && found('b')) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('the sessions did not start their jobs in time');
};

await ready();
const ps = (args) =>
  spawnSync('ps', args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }).stdout;
const listingText = ps(psTable.listingArgs);
const environText = ps(psTable.environArgs);
const rows = psTable.parseListing(listingText);
const markers = psTable.parseEnviron(environText, rows);

const marked = new Set(Object.values(sessions));
const keep = new Set([1]);
const under = (pid) => {
  for (const row of rows) {
    if (row.ppid === pid && !keep.has(row.pid)) {
      keep.add(row.pid);
      under(row.pid);
    }
  }
};
for (const child of Object.values(children)) {
  keep.add(child.pid);
  under(child.pid);
}
for (const row of rows) {
  if (marked.has(markers.get(row.pid) ?? '')) keep.add(row.pid);
  if (row.ppid === 1 && row.command.includes('120002')) keep.add(row.pid);
}

const pidOf = (line) => Number(/^\s*(\d+)/u.exec(line)?.[1]);
const listing = listingText.split('\n').filter((line) => keep.has(pidOf(line)));
const commands = new Map(rows.map((r) => [r.pid, r.command]));
const environ = environText
  .split('\n')
  .filter((line) => keep.has(pidOf(line)))
  .flatMap((line) => {
    const [, lead = '', rest = ''] = /^(\s*\d+ ?)(.*)$/u.exec(line) ?? [];
    const command = commands.get(pidOf(line)) ?? '';
    if (!rest.startsWith(command)) return [];
    const flux = rest
      .slice(command.length)
      .split(' ')
      .filter((token) => token.startsWith('FLUX_'));
    return [[`${lead}${command}`, ...flux].join(' ')];
  });

const base = join(outDir, 'two-sessions');
writeFileSync(`${base}.listing.txt`, `${listing.join('\n')}\n`);
writeFileSync(`${base}.environ.txt`, `${environ.join('\n')}\n`);
const version = spawnSync(process.env.FLUX_CLAUDE ?? 'claude', ['--version'], {
  encoding: 'utf8',
}).stdout.trim();
const meta = {
  agent: 'Claude Code',
  version,
  platform: process.platform,
  capturedAt: new Date().toISOString().slice(0, 10),
  daemonPid: process.pid,
  fluxEntry: fluxMcpEntry(),
  sessions,
  agents: { a: children.a.pid, b: children.b.pid },
  jobs,
  listingArgs: psTable.listingArgs,
  environArgs: psTable.environArgs,
  source:
    'One `ps` listing and one `ps -E` run under LC_ALL=C on macOS while two real `claude` sessions ran (haiku, the daemon’s stream-json flags, a Flux MCP server from this package’s entry, FLUX_SESSION in the environment, each its own process group, this script as their parent). Rows kept: both sessions’ trees, every process marked with either session, one unmarked orphaned job, pid 1; of each environment only the FLUX_ variables. Captured by capture-ps.mjs, then scrubbed; nothing edited.',
};
writeFileSync(`${base}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);

for (const child of Object.values(children)) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // Gone already.
  }
}
for (const row of rows) {
  const job = markers.get(row.pid) !== undefined || row.command.includes('120002');
  if (row.ppid === 1 && job && /setTimeout/u.test(row.command)) process.kill(row.pid, 'SIGKILL');
}
const scrub = new URL('../../scrub-fixtures.ts', import.meta.url).pathname;
const files = ['listing.txt', 'environ.txt', 'meta.json'].map((ext) => `${base}.${ext}`);
spawnSync(process.execPath, [scrub, ...files], { stdio: 'inherit' });
console.log('kept', listing.length, 'rows');
