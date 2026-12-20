import type { HarnessKind, ReportPayload } from '@flux/protocol';
import { guards, reportPayload } from '@flux/protocol';
import { chmod, unlink } from 'node:fs/promises';
import type { Server, Socket } from 'node:net';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';

import type { ReportMode } from './chain-floor/create-report-store.ts';
import { managerEvents } from './manager-events.ts';
import type { FleetFilter } from './manager/fleet-filter.ts';
import { fleetFilter } from './manager/fleet-filter.ts';
import type { PrUntil } from './pr-control.ts';
import { prControl } from './pr-control.ts';

// The daemon's local control socket (ADR 0008): newline-delimited JSON over a Unix socket.
// The Flux MCP server calls `ask`, `notify`, `report` (flux_report, ADR 0063 § 4), `compact`, `offer` (flux_file_send, ADR 0036) and
// `pr.status`/`pr.wait` (the PR tools, ADR 0045)
// on it from inside an agent session, and its Stop hook mode `stop.check` (ADR 0042 § 19); `flux pair` calls `pair` and `flux devices rm` calls
// `devices.rm`, so a revocation reaches the live channels, and `flux send` calls `script.send`
// (ADR 0059). Nothing here is reachable from outside the box, and the socket is 0600, so only the
// daemon's own user can reach it.

// The manager verbs (ADR 0025) all carry `session`, the CALLER: the daemon authorises them
// against that session's persisted `manager` flag. The mutating verbs also carry `target`, the
// acted-on session.
export type ControlRequest =
  | { type: 'ask'; session: string; question: string; options?: string[]; timeoutMs?: number }
  | {
      type: 'notify';
      session: string;
      summary: string;
      level: 'info' | 'done' | 'blocked';
      // ADR 0060 § 4: kept only on `blocked`.
      urgent?: boolean;
      // ADR 0061 § 1: push this notify to the phone, on any level.
      push?: boolean;
    }
  | { type: 'compact'; session: string; focus?: string }
  // `flux_report` (ADR 0063 § 4, report-tool.ts): a managed session's turn-end report.
  | ({ type: 'report'; session: string } & ReportPayload)
  // `path` is the agent's, absolute or relative to the session's worktree.
  | { type: 'offer'; session: string; path: string; note?: string }
  // `flux_sessions_list` (ADR 0046 § 4): the filters, each optional (manager/fleet-filter.ts).
  | ({ type: 'sessions.list'; session: string } & FleetFilter)
  | {
      type: 'session.open';
      session: string;
      repo: string;
      branch: string;
      harness: HarnessKind;
      agent?: string;
      model?: string;
      effort?: string;
      base?: string;
      title?: string;
      // A `chain` manager's default for how the child reports (ADR 0042 § 6).
      report?: ReportMode;
    }
  | { type: 'session.send'; session: string; target: string; text: string; report?: ReportMode }
  | { type: 'session.close'; session: string; target: string }
  // `flux_session_rename`: a new title for one of the caller's children (manager/rename-target.ts).
  | { type: 'session.rename'; session: string; target: string; title: string }
  // `brief` (ADR 0042 § 8): the target's last report only.
  | { type: 'session.read'; session: string; target: string; limit?: number; brief?: boolean }
  // `flux_session_wait` (ADR 0046 § 1): blocks until the target meets `until` or returns early;
  // `timeoutMs` is held to an hour (manager/wait-target.ts). The tool asks for 1 to 25 minutes;
  // there is no floor here. A wait changes nothing, so it is safe to re-issue; one re-issued after
  // a daemon restart (wait-again.ts) carries `since`, when the first began (epoch ms).
  | {
      type: 'session.wait';
      session: string;
      target: string;
      until: 'idle' | 'question' | 'done' | 'blocked';
      timeoutMs?: number;
      since?: number;
    }
  // `flux_session_answer` (ADR 0042 § 9): answers the target's open ask `askId`.
  | { type: 'session.answer'; session: string; target: string; askId: string; answer: string }
  // `flux_events_read`: logged events of one session (`target`) or all, filtered (manager-events.ts).
  | {
      type: 'events.read';
      session: string;
      target?: string;
      kinds?: ('notify' | 'reply' | 'state')[];
      level?: 'info' | 'done' | 'blocked';
      since?: string;
      limit?: number;
    }
  // `flux_session_broadcast` (manager-broadcast.ts): `text` to each of `targets`, or to every live
  // session the caller opened.
  // `report` (ADR 0042 § 6) is carried onto each copy's send.
  | {
      type: 'session.broadcast';
      session: string;
      text: string;
      targets: string[];
      report?: ReportMode;
    }
  | {
      type: 'session.broadcast';
      session: string;
      text: string;
      children: true;
      report?: ReportMode;
    }
  // The report gate's Stop hook (ADR 0042 § 19): may the running turn end? `tail` is the hook's
  // last assistant message.
  | { type: 'stop.check'; session: string; tail?: string }
  // The Flux PR tools (pr-control.ts, ADR 0045): one PR's last polled state, or a wait on it.
  // `repo` is `owner/name`; `sha` names the head a `checks` or `clean` wait is for.
  // A status's `timeoutMs` (held to its 90 seconds) bounds one re-issued after a restart.
  | { type: 'pr.status'; session: string; repo: string; number: number; timeoutMs?: number }
  | {
      type: 'pr.wait';
      session: string;
      repo: string;
      number: number;
      until: PrUntil;
      sha?: string;
      timeoutMs?: number;
      // One re-issued after a restart (wait-again.ts): when the first began, epoch ms.
      since?: number;
      // ADR 0058: answered at once, the daemon keeping the wait and sending the session its end
      // (create-pr-wakes.ts); its `timeoutMs` is held to a day, not an hour.
      background?: true;
    }
  | { type: 'pair' }
  | { type: 'devices.rm'; deviceId: string }
  // `flux send` (ADR 0059): a local script's message to `target`, written as the `script` source.
  // It carries no caller: the socket's 0600 mode is the check (script-send.ts).
  | { type: 'script.send'; target: string; text: string }
  // `flux send --wait` (script-wait.ts): blocks until `target` is idle with nothing pending, asks,
  // ends or is archived, then says how the turns after `after` (the send's seq) went. Read-only,
  // no caller, as for `script.send`; `timeoutMs` is held to an hour.
  | { type: 'script.wait'; target: string; after: number; timeoutMs?: number }
  // `flux sessions` (script-sessions.ts): every session's summary, read-only; archived ones only
  // with `archived`.
  | { type: 'script.sessions'; archived?: boolean };

export type ControlReply = { ok: true; result: unknown } | { ok: false; error: string };

export interface ControlSocket {
  listen: () => Promise<void>;
  close: () => Promise<void>;
}

export interface ControlSocketOptions {
  path: string;
  // `signal` aborts when the client goes away before its reply (an interrupted agent).
  handle: (request: ControlRequest, signal: AbortSignal) => Promise<unknown>;
}

const { isString, isRecord, isArrayOf, isBoolean, isInteger, isOneOf, isOptional } = guards;

// A non-blank string: session ids, targets and the open verb's required fields must all be present.
const filled = (v: unknown): v is string => isString(v) && v !== '';

const isReport = (v: unknown): v is ReportMode => isOneOf(v, ['each', 'batch']);

// `session.open` mirrors `sessions.create` params (ADR 0025): required repo/branch/harness, the
// rest optional and, where present, non-blank. Split out so the guard's switch stays short.
const isOpen = (v: Record<string, unknown>): boolean =>
  filled(v['session']) &&
  filled(v['repo']) &&
  filled(v['branch']) &&
  isOneOf(v['harness'], ['claude', 'pi', 'opencode']) &&
  isOptional(v['agent'], filled) &&
  isOptional(v['model'], filled) &&
  isOptional(v['effort'], filled) &&
  isOptional(v['base'], filled) &&
  isOptional(v['title'], isString) &&
  isOptional(v['report'], isReport);

const isAsk = (v: Record<string, unknown>): boolean =>
  isString(v['session']) &&
  isString(v['question']) &&
  isOptional(v['options'], (o): o is string[] => isArrayOf(o, isString)) &&
  isOptional(v['timeoutMs'], (n): n is number => isInteger(n, 1));

// `session.broadcast` carries exactly one of a list of targets and `children: true`.
const isBroadcast = (v: Record<string, unknown>): boolean =>
  filled(v['session']) &&
  filled(v['text']) &&
  isOptional(v['report'], isReport) &&
  ((isArrayOf(v['targets'], filled) && v['children'] === undefined) ||
    (v['children'] === true && v['targets'] === undefined));

// `report` (ADR 0042 § 6) on a send, `brief` (§ 8) on a read.
const isSend = (v: Record<string, unknown>): boolean =>
  filled(v['session']) &&
  filled(v['target']) &&
  filled(v['text']) &&
  isOptional(v['report'], isReport);

const isRead = (v: Record<string, unknown>): boolean =>
  filled(v['session']) &&
  filled(v['target']) &&
  isOptional(v['limit'], (n): n is number => isInteger(n, 1)) &&
  isOptional(v['brief'], (b): b is boolean => typeof b === 'boolean');

const isWait = (v: Record<string, unknown>): boolean =>
  filled(v['session']) &&
  filled(v['target']) &&
  isOneOf(v['until'], ['idle', 'question', 'done', 'blocked']) &&
  isOptional(v['timeoutMs'], (n): n is number => isInteger(n, 1)) &&
  isOptional(v['since'], (n): n is number => isInteger(n, 1));

const isNotify = (v: Record<string, unknown>): boolean =>
  isString(v['session']) &&
  isString(v['summary']) &&
  isOneOf(v['level'], ['info', 'done', 'blocked']) &&
  isOptional(v['urgent'], isBoolean) &&
  isOptional(v['push'], isBoolean);

// A local script's verbs (ADR 0059): a send, and the read-only wait and list.
const isScript = (v: Record<string, unknown>): boolean => {
  if (v['type'] === 'script.sessions') return isOptional(v['archived'], isBoolean);
  if (v['type'] === 'script.send') return filled(v['target']) && filled(v['text']);
  return (
    filled(v['target']) &&
    isInteger(v['after'], 0) &&
    isOptional(v['timeoutMs'], (n): n is number => isInteger(n, 1))
  );
};

const isRequest = (v: unknown): v is ControlRequest => {
  if (!isRecord(v)) return false;
  switch (v['type']) {
    case 'ask':
      return isAsk(v);
    case 'notify':
      return isNotify(v);
    case 'report':
      return filled(v['session']) && reportPayload.is(v);
    case 'compact':
      return filled(v['session']) && isOptional(v['focus'], filled);
    case 'offer':
      return filled(v['session']) && filled(v['path']) && isOptional(v['note'], isString);
    case 'sessions.list':
      return fleetFilter.isList(v);
    case 'session.open':
      return isOpen(v);
    case 'session.send':
      return isSend(v);
    case 'session.close':
      return filled(v['session']) && filled(v['target']);
    case 'session.rename':
      return filled(v['session']) && filled(v['target']) && filled(v['title']);
    case 'session.read':
      return isRead(v);
    case 'session.wait':
      return isWait(v);
    case 'session.answer':
      return (
        filled(v['session']) && filled(v['target']) && filled(v['askId']) && filled(v['answer'])
      );
    case 'session.broadcast':
      return isBroadcast(v);
    case 'stop.check':
      return filled(v['session']) && isOptional(v['tail'], isString);
    case 'pair':
      return true;
    case 'devices.rm':
      return isString(v['deviceId']);
    case 'script.send':
    case 'script.wait':
    case 'script.sessions':
      return isScript(v);
    default:
      return (v['type'] === 'events.read' && managerEvents.is(v)) || prControl.is(v);
  }
};

const parse = (line: string): ControlRequest | null => {
  try {
    const parsed: unknown = JSON.parse(line);
    return isRequest(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const serve = (socket: Socket, handle: ControlSocketOptions['handle']): void => {
  const reply = (message: ControlReply): void => {
    socket.write(`${JSON.stringify(message)}\n`);
  };
  socket.on('error', () => {});
  const gone = new AbortController();
  socket.on('close', () => {
    gone.abort();
  });
  // readline re-emits the socket's errors on the Interface; a client that hangs up mid-line
  // (an interrupted agent) must not take the daemon down with an unhandled ECONNRESET.
  const lines = createInterface({ input: socket });
  lines.on('error', () => {});
  lines.on('line', (line) => {
    const request = parse(line);
    if (request === null) {
      reply({ ok: false, error: 'bad request' });
      return;
    }
    handle(request, gone.signal)
      .then((result) => {
        reply({ ok: true, result });
        return null;
      })
      .catch((error: unknown) => {
        reply({ ok: false, error: error instanceof Error ? error.message : String(error) });
      });
  });
};

export const createControlSocket = (options: ControlSocketOptions): ControlSocket => {
  // Open connections are agents blocked in `ask`; `server.close` alone would wait for them.
  const open = new Set<Socket>();
  const server: Server = createServer((socket) => {
    open.add(socket);
    socket.once('close', () => {
      open.delete(socket);
    });
    serve(socket, options.handle);
  });
  return {
    listen: async () => {
      // A stale socket file from a previous run would refuse the bind.
      await unlink(options.path).catch(() => null);
      // Only the daemon's user may connect (ADR 0059): a script's `flux send` has no other check,
      // and the manager verbs trust the caller's session id. The umask makes the socket 0600 as
      // it is bound, so no other user can connect between the bind and the chmod. Node binds a
      // socket path inside `listen` itself, so the umask is put back as soon as that returns: it
      // is the whole process's, and agents spawned meanwhile would inherit it.
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        const umask = process.umask(0o077);
        try {
          server.listen(options.path, () => {
            resolve();
          });
        } finally {
          process.umask(umask);
        }
      });
      await chmod(options.path, 0o600).catch(async (error: unknown) => {
        await new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        });
        throw error;
      });
    },
    close: () =>
      new Promise((resolve) => {
        for (const socket of open) socket.destroy();
        server.close(() => {
          resolve();
        });
      }),
  };
};
