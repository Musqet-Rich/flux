// Captures the real `claude` runs that ADR 0042 step 2 depends on (design note § 4's and § 19's
// prerequisites): a write sent while a turn runs, a backgrounded command, and a Stop hook passed
// through `--settings`. Fixtures are captured, never hand-edited (engineering.md § Testing); the
// outputs go through the mechanical scrub (../../scrub-fixtures.ts), part of capturing.
// Usage: node capture-routing.mjs <scenario> <outDir>
//   scenario: queued-mid-turn | background-task | stop-hook | stop-hook-tasks
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [scenario = '', outDir = '.'] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const cwd = mkdtempSync(join(tmpdir(), 'flux-capture-'));

const user = (content) => ({ type: 'user', message: { role: 'user', content } });

// The Stop hook blocks the first stop of each turn once, as § 19's report gate would, and lets
// the continued turn stop. It records what it was given beside the outputs.
const hookLog = join(cwd, 'stop-hook-input.jsonl');
const hookScript = join(cwd, 'stop-hook.mjs');
writeFileSync(
  hookScript,
  [
    "import { appendFileSync, readFileSync } from 'node:fs';",
    "const input = JSON.parse(readFileSync(0, 'utf8'));",
    `appendFileSync(${JSON.stringify(hookLog)}, JSON.stringify(input) + '\\n');`,
    "if (input.stop_hook_active !== true && !process.argv.includes('--record-only')) {",
    "  process.stdout.write(JSON.stringify({ decision: 'block', reason: 'Report first: reply with the single word reported.' }));",
    '}',
  ].join('\n'),
);

const scenarios = {
  'queued-mid-turn': {
    note: 'The first message asks for a slow Bash call; the second is written as soon as that tool call starts, while the turn still runs.',
    first: user('Use the Bash tool to run `sleep 6`, then reply with the single word first.'),
    // Written once, when the first turn's tool call starts.
    midTurn: { when: '"type":"tool_use"', message: user('Reply with the single word second.') },
    linger: 15_000,
  },
  'background-task': {
    note: 'One message asks for a backgrounded Bash command; stdin stays open 45 seconds after the reply, to see whether the task ending starts a turn by itself.',
    first: user(
      'Use the Bash tool with run_in_background set to true to run `sleep 5; echo bg-done`. Do not wait for it. Then reply with the single word started.',
    ),
    linger: 45_000,
  },
  'stop-hook': {
    note: 'A Stop hook given through --settings blocks the first stop of each turn once (decision block, reason asking for the word reported) and lets the continued turn stop; two turns, the second written after the first result.',
    first: user('Reply with the single word ok.'),
    second: user('Reply with the single word again.'),
    settings: {
      hooks: { Stop: [{ hooks: [{ type: 'command', command: `node ${hookScript}` }] }] },
    },
    linger: 5_000,
  },
  'stop-hook-tasks': {
    note: 'A record-only Stop hook (it never blocks) given through --settings. The first message starts two backgrounded Bash commands, a short one that ends during the turn and a long one still running at its stop; the long one ending then starts a turn by itself; the second message, written after that turn, asks for a tool call and no text, as a notify-only turn would.',
    first: user(
      'Use the Bash tool twice with run_in_background set to true: first `sleep 2; echo quick-done`, then `sleep 25; echo slow-done`. Do not wait for them. Then use the Bash tool in the foreground to run `sleep 6`. Then reply with the single word started.',
    ),
    second: user(
      'Use the Bash tool to run `true`. This is a test of an empty reply: after the tool result, your final message must be completely empty, with no words at all.',
    ),
    // Sent after the turn the long task starts by itself.
    secondAfter: 2,
    settings: {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: `node ${hookScript} --record-only` }] }],
      },
    },
    linger: 40_000,
  },
};

const run = scenarios[scenario];
if (run === undefined) {
  console.error(`unknown scenario ${scenario}; one of ${Object.keys(scenarios).join(', ')}`);
  process.exit(2);
}

const args = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--dangerously-skip-permissions',
  '--replay-user-messages',
  '--model',
  'claude-haiku-4-5',
  '--setting-sources',
  'project',
  '--strict-mcp-config',
  '--mcp-config',
  '{"mcpServers":{}}',
  '--no-session-persistence',
  ...(run.settings === undefined ? [] : ['--settings', JSON.stringify(run.settings)]),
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
const input = [run.first];
let out = '';
let err = '';
let results = 0;
let midSent = false;
let idle = null;
const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
const lingerThenEnd = () => {
  if (idle !== null) clearTimeout(idle);
  idle = setTimeout(() => child.stdin.end(), run.linger);
};
child.stderr.on('data', (c) => {
  err += c;
});
child.stdout.on('data', (c) => {
  out += c;
  if (run.midTurn !== undefined && !midSent && out.includes(run.midTurn.when)) {
    midSent = true;
    input.push(run.midTurn.message);
    send(run.midTurn.message);
  }
  const seen = out.split('\n').filter((l) => l.includes('"type":"result"')).length;
  if (seen === results) return;
  results = seen;
  if (run.second !== undefined && results === (run.secondAfter ?? 1)) {
    input.push(run.second);
    send(run.second);
    return;
  }
  lingerThenEnd();
});
send(run.first);
const hardStop = setTimeout(() => child.kill('SIGTERM'), 180_000);

child.on('exit', (code, signal) => {
  clearTimeout(hardStop);
  if (idle !== null) clearTimeout(idle);
  const base = join(outDir, scenario);
  writeFileSync(`${base}.jsonl`, out);
  writeFileSync(`${base}.stderr.txt`, err);
  const version = spawnSync(process.env.FLUX_CLAUDE ?? 'claude', ['--version'], {
    encoding: 'utf8',
  }).stdout.trim();
  let hookInput = '';
  if (run.settings !== undefined) {
    hookInput = spawnSync('cat', [hookLog], { encoding: 'utf8' }).stdout;
    writeFileSync(`${base}.hook-input.jsonl`, hookInput);
  }
  writeFileSync(
    `${base}.meta.json`,
    `${JSON.stringify(
      {
        code,
        signal,
        args: run.settings === undefined ? args : [...args.slice(0, -1), '<the settings above>'],
        settings: run.settings,
        agent: 'Claude Code',
        version,
        capturedAt: new Date().toISOString().slice(0, 10),
        input,
        source: `Every stdout line of one real \`claude\` process (the daemon's base flags plus --replay-user-messages, an empty MCP config with --strict-mcp-config, no session persistence, and the environment ENABLE_CLAUDEAI_MCP_SERVERS=false, CLAUDE_CODE_DISABLE_AUTO_MEMORY=1, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1, MAX_THINKING_TOKENS=0; an empty scratch directory under the system temp dir). ${run.note} Captured by capture-routing.mjs; nothing edited (ADR 0042 design note §§ 4, 19).`,
      },
      null,
      2,
    )}\n`,
  );
  const scrub = new URL('../../scrub-fixtures.ts', import.meta.url).pathname;
  const files = ['jsonl', 'stderr.txt', 'meta.json']
    .concat(run.settings === undefined ? [] : ['hook-input.jsonl'])
    .map((ext) => `${base}.${ext}`);
  spawnSync(process.execPath, [scrub, ...files], { stdio: 'inherit' });
  console.log('exit', code, signal, 'stdout bytes', out.length, 'results', results);
});
