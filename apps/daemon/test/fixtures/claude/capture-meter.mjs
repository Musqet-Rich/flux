// Captures the real `claude` run the session meter's delivery rests on (docs/protocol.md § 7
// Session meter): a write whose agent-bound text ends with the meter line, built by the daemon's
// own formatter, sent the way the daemon then sent it (its base flags, before --replay-user-messages).
// It shows that the model reads the line and that the process does not echo the write back, so
// the logged `msg.user` is only ever the daemon's own copy of the operator's text. Fixtures are
// captured, never hand-edited (engineering.md § Testing); the outputs go through the scrub.
// Usage: node capture-meter.mjs <outDir>
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sessionMeter } from '../../../src/session-meter.ts';

const [outDir = '.'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const cwd = mkdtempSync(join(tmpdir(), 'flux-capture-'));

const line = sessionMeter.line({
  context: { tokens: 142_400, high: 150_000 },
  span: { ms: 47 * 60_000, tokens: 3_140_000, from: 'compaction' },
});
const write = `How many minutes have passed since your last compaction, by the meter? Reply with the number only.\n\n${line}`;
const input = [{ type: 'user', message: { role: 'user', content: write } }];

const args = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--dangerously-skip-permissions',
  '--model',
  'claude-haiku-4-5',
  '--setting-sources',
  'project',
  '--strict-mcp-config',
  '--mcp-config',
  '{"mcpServers":{}}',
  '--no-session-persistence',
];
const child = spawn(process.env.FLUX_CLAUDE ?? 'claude', args, {
  cwd,
  stdio: ['pipe', 'pipe', 'pipe'],
  env: {
    ...process.env,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    MAX_THINKING_TOKENS: '0',
  },
});
let out = '';
let err = '';
child.stderr.on('data', (c) => {
  err += c;
});
child.stdout.on('data', (c) => {
  out += c;
  if (out.includes('"type":"result"')) child.stdin.end();
});
child.stdin.write(`${JSON.stringify(input[0])}\n`);
const hardStop = setTimeout(() => child.kill('SIGTERM'), 120_000);

child.on('exit', (code, signal) => {
  clearTimeout(hardStop);
  const base = join(outDir, 'meter-line');
  writeFileSync(`${base}.jsonl`, out);
  writeFileSync(`${base}.stderr.txt`, err);
  const version = spawnSync(process.env.FLUX_CLAUDE ?? 'claude', ['--version'], {
    encoding: 'utf8',
  }).stdout.trim();
  const meta = {
    code,
    signal,
    args,
    agent: 'Claude Code',
    version,
    capturedAt: new Date().toISOString().slice(0, 10),
    input,
    source:
      "Every stdout line of one real `claude` process (the daemon's base flags, without --replay-user-messages as the daemon runs it, plus an empty MCP config with --strict-mcp-config, no session persistence, and the environment ENABLE_CLAUDEAI_MCP_SERVERS=false, CLAUDE_CODE_DISABLE_AUTO_MEMORY=1, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1, MAX_THINKING_TOKENS=0; an empty scratch directory under the system temp dir). One write whose text ends with the session meter's line, made by src/session-meter.ts; the question can only be answered from that line. Captured by capture-meter.mjs; nothing edited.",
  };
  writeFileSync(`${base}.meta.json`, `${JSON.stringify(meta, null, 2)}\n`);
  const scrub = new URL('../../scrub-fixtures.ts', import.meta.url).pathname;
  const files = ['jsonl', 'stderr.txt', 'meta.json'].map((ext) => `${base}.${ext}`);
  spawnSync(process.execPath, [scrub, ...files], { stdio: 'inherit' });
  console.log('exit', code, signal, 'stdout bytes', out.length);
});
