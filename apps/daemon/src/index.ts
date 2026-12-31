#!/usr/bin/env node
import { ProtocolError, guards } from '@flux/protocol';
import { existsSync } from 'node:fs';
import { hostname, userInfo } from 'node:os';
import { join } from 'node:path';

import type { Daemon } from './create-daemon.ts';
import {
  createDaemon,
  defaultRelayUrl,
  detectDistDir,
  claudeAccountReader,
  cleanPath,
  runHelp,
} from './create-daemon.ts';
import { controlClient } from './control-client.ts';
import { DaemonError } from './daemon-error.ts';
import { scriptCli } from './script-cli.ts';
import { runServiceCli } from './service/run-service-cli.ts';
import { runUpdateCheck } from './update/run-update-check.ts';

// `flux daemon`: the box side of Flux (architecture.md § Daemon). Configuration is environment:
//   FLUX_RELAY_URL   the relay origin; default the public relay, set it only to self-host
//   FLUX_DATA_DIR    state directory, default ~/.flux
//   FLUX_REPOS_DIR   directory whose subdirectories are the repositories, default ~/repos
//   FLUX_CLAUDE      the claude binary, default `claude` on PATH
//   FLUX_CLAUDE_DIR  the agent's config directory (CLAUDE.md, settings.json, transcripts),
//                    default CLAUDE_CONFIG_DIR as the agent reads it, else ~/.claude; set it
//                    only to where the agent itself looks, or the two stop agreeing
//   FLUX_PI          the pi binary, default `pi` on PATH
//   FLUX_PI_PROVIDER pi's --provider (e.g. anthropic); unset, pi's own settings decide
//   FLUX_PI_MODEL    pi's --model; unset, pi's own settings decide
//   FLUX_OPENCODE    the opencode binary, default `opencode` on PATH (ADR 0027)
//   FLUX_PUSH_SUBJECT VAPID contact (mailto: or https: URL) shown to push services
//   FLUX_QR_INVERT   set to 1 on a light terminal; the pairing QR is drawn for a dark one
// `flux send [--wait] <session> [text]` hands a local script's message to a session over the
// socket, and `flux sessions` lists the sessions.
// `flux help [term]` prints the bundled operator manual (help/manual.ts) — the topic overview with
// no term, or the section matching the term — needing no relay URL, daemon or socket. `flux pair`
// asks a running daemon for a fresh pairing URL over its control socket. `flux
// devices ls` opens the database directly; `flux devices rm <id>` goes through the socket too,
// so the live daemon cuts the device's channel off, and only falls back to the database when
// no daemon is running. The PWA's settings screen does the same over the wire; repos dir and
// notification triggers are changed there, the environment only sets their starting values.

const { isString } = guards;
// First, so whatever runs from here on, or is handed this environment, gets the clean PATH.
cleanPath(process.env);
const env = process.env;
const home = env['HOME'] ?? '/';
const dataDir = env['FLUX_DATA_DIR'] ?? join(home, '.flux');
const command = process.argv[2] ?? 'daemon';

const controlRequest = (sent: Record<string, unknown>): Promise<Record<string, unknown>> =>
  controlClient.request(dataDir, sent);

const printPairing = (url: string): void => {
  controlClient.printPairing(url, env['FLUX_QR_INVERT'] === '1');
};

const pairViaSocket = async (): Promise<string> => {
  const url = (await controlRequest({ type: 'pair' }))['url'];
  if (!isString(url)) throw new DaemonError('internal', 'daemon refused');
  return url;
};

// Revokes through the live daemon so the device is cut off now; without one, the database
// alone, which the next daemon start honours.
const removeDevice = async (daemon: Daemon, deviceId: string): Promise<void> => {
  try {
    await controlRequest({ type: 'devices.rm', deviceId });
    console.log(`removed ${deviceId}`);
  } catch (error) {
    if (!(error instanceof DaemonError) || error.code !== 'agent_unavailable') throw error;
    await daemon.removeDevice(deviceId);
    console.log(`removed ${deviceId} (no running daemon: revoked in the database only)`);
  }
};

// `pair` talks to the running daemon only, so it needs no relay URL: `flux pair` works from any
// shell of the daemon's user with the default data dir.
if (command === 'pair') {
  try {
    printPairing(await pairViaSocket());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  process.exit(0);
}

// `flux send <session> [text…]` (ADR 0059): a local script's message to a session, the text its
// arguments joined, or stdin with none; `--wait` blocks until the session is done with it and
// exits 0, 1 or 2 on how it went. `flux sessions` lists the sessions to send to (script-cli.ts).
// The daemon labels a message as data from a local script, with no authority, before the agent
// sees it. Like `flux pair`, both need only the running daemon.
const readStdin = async (): Promise<string> => {
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) text += String(chunk);
  return text.replace(/\r?\n$/u, '');
};

// A pipe is written asynchronously on macOS, so a long reply is flushed before the exit.
const flushed = (stream: NodeJS.WriteStream) =>
  new Promise<void>((resolve) => {
    stream.write('', () => {
      resolve();
    });
  });

if (command === 'send' || command === 'sessions') {
  const io = {
    request: controlRequest,
    out: (text: string) => {
      console.log(text);
    },
    err: (text: string) => {
      console.error(text);
    },
    stdin: () => (process.stdin.isTTY ? null : readStdin()),
  };
  const run = command === 'send' ? scriptCli.send : scriptCli.sessions;
  let code = 1;
  try {
    code = await run(process.argv.slice(3), io);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
  }
  await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
  process.exit(code);
}

// `flux service install|uninstall|status` writes the host's supervisor manifest (ADR 0022 § 6).
// It is a host concern only — no relay URL, no Daemon instance, nothing on the wire — so it runs
// here, like `flux pair`, with the effects (fs, systemctl/launchctl) injected via `realServiceIo`.
if (command === 'service') {
  try {
    const lines = await runServiceCli(process.argv[3], {
      platform: process.platform,
      hasSystemd: existsSync('/run/systemd/system'),
      isRoot: process.getuid?.() === 0,
      // Only an installed bundle can be supervised: its `ExecStart` runs the sibling `index.mjs`
      // under plain node. A source checkout has none, so `service install` refuses it (ADR 0022).
      installed: detectDistDir(process.argv[1] ?? '', { exists: existsSync }) !== null,
      user: userInfo().username,
      home,
      node: process.execPath,
      entry: process.argv[1] ?? '',
      dataDir,
      env,
    });
    for (const line of lines) console.log(line);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  process.exit(0);
}

// `flux update --check` runs the discovery + verify-only dry-run standalone (ADR 0021/0022): no
// relay URL, no Daemon instance, no control socket, so a fresh box can prove a published release
// against the trusted keys before self-updating. It fetches and verifies but NEVER applies. Like
// `flux pair`/`flux service` it dispatches here, before `createDaemon`. Exits non-zero only on an
// unexpected error, not on "up to date".
if (command === 'update') {
  if ((process.argv[3] ?? '') !== '--check') {
    console.error('usage: flux update --check');
    process.exit(2);
  }
  try {
    await runUpdateCheck({
      distDir: detectDistDir(process.argv[1] ?? '', { exists: existsSync }),
      fetch: (url) => globalThis.fetch(url),
      log: (line) => {
        console.log(line);
      },
      ...(env['FLUX_RELEASE_REPO'] === undefined ? {} : { repo: env['FLUX_RELEASE_REPO'] }),
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  process.exit(0);
}

// `flux help [term]` prints the bundled manual (help/manual.ts) — a topic overview, or the section
// matching the term. It is pure text: no relay URL, no Daemon instance, no control socket, so it
// dispatches here before `createDaemon`, like `flux pair`. The term is the arguments joined.
if (command === 'help') {
  console.log(runHelp(process.argv.slice(3).join(' ')));
  process.exit(0);
}

// Only `daemon` talks to the relay; `devices` opens the database and needs no URL, so it works
// from a login shell without the unit's environment file. Unset FLUX_RELAY_URL means the public
// relay (defaultRelayUrl): a fresh install pairs with nothing to configure; override to self-host.
const relayUrl = env['FLUX_RELAY_URL'] ?? defaultRelayUrl;

// `flux daemon` owns the data directory before anything in it is opened (ADR 0017, ADR 0063
// slice 32): a second one exits 3 with the reason, having migrated and written nothing.
const refused = (error: unknown): never => {
  if (!(error instanceof DaemonError) || error.code !== 'conflict') throw error;
  console.error(`flux daemon: ${error.message}`);
  process.exit(3);
};

const daemon = await createDaemon({
  lockFirst: command === 'daemon',
  dataDir,
  relayUrl,
  reposDir: env['FLUX_REPOS_DIR'] ?? join(home, 'repos'),
  daemonName: `flux@${hostname()}`,
  pushSubject: env['FLUX_PUSH_SUBJECT'] ?? `https://${hostname()}`,
  ...(env['FLUX_CLAUDE'] === undefined ? {} : { claudeCommand: env['FLUX_CLAUDE'] }),
  claudeDir: env['FLUX_CLAUDE_DIR'] ?? env['CLAUDE_CONFIG_DIR'] ?? join(home, '.claude'),
  // Claude inherits this environment, so its login is read from where Claude itself reads it
  // (claude-account-reader.ts), not from FLUX_CLAUDE_DIR.
  claudeAccount: claudeAccountReader(env, home),
  home,
  ...(env['FLUX_PI'] === undefined ? {} : { piCommand: env['FLUX_PI'] }),
  ...(env['FLUX_PI_PROVIDER'] === undefined ? {} : { piProvider: env['FLUX_PI_PROVIDER'] }),
  ...(env['FLUX_PI_MODEL'] === undefined ? {} : { piModel: env['FLUX_PI_MODEL'] }),
  ...(env['FLUX_OPENCODE'] === undefined ? {} : { opencodeCommand: env['FLUX_OPENCODE'] }),
  // Self-update (ADR 0022): the installed bundle is the siblings of the running index.mjs; a
  // source checkout has no such bundle and self-update is refused.
  distDir: detectDistDir(process.argv[1] ?? '', { exists: existsSync }),
  ...(env['FLUX_RELEASE_REPO'] === undefined ? {} : { releaseRepo: env['FLUX_RELEASE_REPO'] }),
}).catch(refused);

// SIGTERM stops the daemon within its budget (ADR 0017); a second signal, or the budget
// running out, kills every agent's group and exits at once rather than let a stuck agent keep
// two daemons alive or outlive this one.
const shutdownBudgetMs = 10_000;
const exitNow = (why: string): void => {
  console.error(`flux daemon: ${why}, killing agents and exiting now`);
  daemon.abandon();
  process.exit(1);
};
const installShutdown = (): void => {
  let stopping = false;
  const shutdown = (signal: string): void => {
    if (stopping) {
      exitNow(`second ${signal}`);
      return;
    }
    stopping = true;
    console.error(`flux daemon: ${signal}, stopping`);
    setTimeout(() => {
      exitNow('shutdown budget exceeded');
    }, shutdownBudgetMs).unref();
    daemon
      .stop()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

const startDaemon = async (): Promise<void> => {
  try {
    const settled = await daemon.start();
    if (settled.asks > 0 || settled.sessions > 0) {
      console.log(
        `flux daemon: settled ${settled.asks} orphaned ask(s), ${settled.sessions} stuck session(s)`,
      );
    }
  } catch (error) {
    // A plaintext relay off loopback is refused here (protocol.md § 2), like a missing URL.
    if (error instanceof ProtocolError && error.code === 'insecure_transport') {
      console.error(`FLUX_RELAY_URL: ${error.message}`);
      process.exit(2);
    }
    if (!(error instanceof DaemonError) || error.code !== 'conflict') throw error;
    console.error(error.message);
    process.exit(3);
  }
};

if (command === 'daemon') {
  await startDaemon();
  console.log(`flux daemon: relay ${relayUrl}`);
  const agents = daemon.agents.length === 0 ? 'none found on PATH' : daemon.agents.join(', ');
  console.log(`flux daemon: agents ${agents}`);
  // The pairing URL is a secret and minting one opens the pairing window, so it is shown only
  // to a person at a terminal; under systemd the operator runs `flux pair` when they mean it.
  if (process.stdout.isTTY) printPairing(daemon.pairingUrl());
  else console.log('run `flux pair` to pair a device');
  installShutdown();
} else if (command === 'devices') {
  const sub = process.argv[3] ?? 'ls';
  if (sub === 'rm' && process.argv[4] !== undefined) {
    try {
      await removeDevice(daemon, process.argv[4]);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      await daemon.stop();
      process.exit(1);
    }
  } else {
    for (const d of daemon.devices()) {
      console.log(`${d.deviceId}\t${d.name}\t${d.pairedAt}\t${d.lastSeenAt ?? 'never seen'}`);
    }
  }
  await daemon.stop();
} else {
  console.error(
    `unknown command ${command}; use: flux daemon | flux pair | flux send [--wait] <session> [text] | flux sessions | flux help [term] | flux update --check | flux devices ls | flux devices rm <id> | flux service install|uninstall|status`,
  );
  await daemon.stop();
  process.exit(2);
}
