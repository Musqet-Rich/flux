#!/usr/bin/env node
// Stands in for the installed program in the tests of how fluxd starts and ends it. It says how it
// was started, then does what each line it is sent asks for.
import { spawn } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';

const say = (message: object): void => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('2.1.358 (Claude Code)');
  process.exit(0);
}
// What a test wants it to say of the account, with the way it was asked put beside it.
if (args.includes('auth')) {
  const status = process.env['FAKE_STATUS'] ?? '{"loggedIn":false}';
  const settings = readFileSync(String(args[0]).slice('--settings='.length), 'utf8');
  const asked = { args, folder: process.cwd(), env: process.env, settings };
  writeFileSync(process.env['FAKE_ASKED'] ?? '/dev/null', JSON.stringify(asked));
  console.log(status);
  process.exit(Number(process.env['FAKE_STATUS_CODE'] ?? (status.includes('true') ? 0 : 1)));
}
const path = args.find((arg) => arg.startsWith('--settings='))?.slice('--settings='.length);
say({
  type: 'started',
  args,
  env: process.env,
  folder: process.cwd(),
  ...(path !== undefined && {
    settings: JSON.parse(readFileSync(path, 'utf8')) as unknown,
    mode: statSync(path).mode % 0o1000,
  }),
});

const acts: Record<string, (text: string) => void> = {
  raw: (text) => {
    process.stdout.write(text);
  },
  exit: (text) => {
    // Once all before it is out of its hands.
    process.stdout.write('', () => {
      process.exit(Number(text));
    });
  },
  // Goes on for ever, whatever it is told.
  'ignore-term': () => {
    process.on('SIGTERM', () => {
      say({ type: 'term-ignored' });
    });
    say({ type: 'ignoring' });
  },
  // More on stderr than a pipe holds.
  shout: () => {
    process.stderr.write('x'.repeat(1024 * 1024), () => {
      say({ type: 'shouted' });
    });
  },
  // What is written to it from now on fails, though it goes on.
  'close-input': () => {
    process.stdin.destroy();
    createServer().listen(0);
    say({ type: 'closed' });
  },
  // Dies at once, and a command it leaves behind says one thing more.
  'leave-word': () => {
    const script = `sleep 0.2; echo '{"type":"last word"}'`;
    spawn('sh', ['-c', script], { stdio: ['ignore', 'inherit', 'ignore'] });
    process.exit(0);
  },
  // Leaves a command behind that holds the output open.
  'leave-child': () => {
    const child = spawn('sleep', ['30'], { stdio: ['ignore', 'inherit', 'ignore'] });
    say({ type: 'left', pid: child.pid });
  },
};

interface Line {
  readonly act: string;
  readonly text: string;
  readonly type?: string;
  readonly uuid?: string;
  readonly request_id?: string;
  readonly request?: { readonly subtype?: string };
}

// The least of what the real one does, for the tests that run it as a session.
const session = args.find((arg) => /^--(?:session-id|resume)=/u.test(arg))?.replace(/^.*?=/u, '');
let answersLeft = Number(process.env['FAKE_ANSWERS'] ?? Infinity);
const asSession = ({ type, uuid, request_id, request }: Line): void => {
  if (process.env['FAKE_SILENT'] !== undefined) return;
  if (type === 'control_request' && answersLeft > 0) {
    answersLeft -= 1;
    if (process.env['FAKE_EARLY'] !== undefined && request?.subtype === 'initialize')
      say({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
    const subtype = process.env['FAKE_ANSWER'] ?? 'success';
    say({ type: 'control_response', response: { subtype, request_id, response: {} } });
  }
  if (type === 'user') {
    say({ type: 'command_lifecycle', command_uuid: uuid, state: 'started' });
    const apiKeySource = process.env['FAKE_SOURCE'] ?? 'none';
    say({ type: 'system', subtype: 'init', session_id: session, model: 'large', apiKeySource });
    say({ type: 'result', is_error: false });
  }
};

createInterface({ input: process.stdin }).on('line', (line) => {
  const read = JSON.parse(line) as Line;
  acts[read.act]?.(read.text);
  asSession(read);
});
