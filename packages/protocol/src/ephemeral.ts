import type { RateWindow } from './event-payloads.ts';
import { guards } from './guards.ts';
import type { ProcessEntry } from './process-methods.ts';
import { processMethods } from './process-methods.ts';
import type { SessionAccount } from './summary-extras.ts';
import { summaryExtras } from './summary-extras.ts';

// Never logged, may be dropped (protocol.md § 6). `device.revoked` is the one message without a
// session: the box sends it to a device it is about to stop talking to.

export type Ephemeral =
  | { type: 'delta'; session: string; forSeq: number; text: string }
  | { type: 'typing'; session: string; deviceId: string }
  | { type: 'agent.status'; session: string; status: 'thinking' | 'tool' | 'idle' }
  | { type: 'agent.thinking'; session: string; active: boolean; estimatedTokens?: number }
  | { type: 'agent.context'; session: string; tokens: number; model: string; window?: number }
  | { type: 'vcs.changed'; session: string; kind: string }
  // The session's context size and level changed, or a turn ended (ADR 0042 § 20). Live only:
  // a device that missed one reads both from its next `SessionSummary`. `contextTokens` is absent
  // once a `/clear` leaves no size; `contextLevel` is loose like the summary's. `ring` is only
  // ever set by an older box: context is never pushed now (ADR 0060 § 1).
  | {
      type: 'session.context';
      session: string;
      contextTokens?: number;
      contextLevel: string;
      ring?: true;
    }
  // The manager tree's row data changed (ADR 0042 § 17). Live only: a device that missed one reads
  // the same fields from its next `SessionSummary` (attention-summary.ts), where each absent field
  // means the same as here. `session.parent` restates the whole tree position, so an absent
  // `parent` is Unassigned, an absent `chain` or `down` false and an absent `wasUnder` no hint.
  | {
      type: 'session.attention';
      session: string;
      attention: string;
      lastStatus?: string;
      unreadSeq?: number;
      // The subscribed PR's number (ADR 0063 § 7), as `SessionSummary.prWait`.
      prWait?: number;
    }
  | {
      type: 'session.parent';
      session: string;
      parent?: string;
      chain?: boolean;
      down?: boolean;
      wasUnder?: string;
      // As `SessionSummary.tier`: a re-parent or a `chain` change can move the session's tier.
      tier?: string;
      // As `SessionSummary.archived`: a manager's archive or revive (ADR 0063 § 13) takes the
      // session out of the tree or puts it back, which the device learns without a refetch.
      archived?: boolean;
    }
  // The session's Claude account changed: read at a spawn, or with a `rate_limit` reading after a
  // `/login` (summary-extras.ts); or the box filed a reading under no account, sent after that
  // event. Restates the account and its usage whole, an absent field meaning none; a named
  // account's usage is that of every session on it. Live only: a device that missed one reads both from its next `SessionSummary`.
  | { type: 'session.account'; session: string; account?: SessionAccount; usage?: RateWindow[] }
  // The session's live processes changed (ADR 0063 § 14): restated whole, oldest first, an empty
  // list meaning none. Live only: a device that missed one reads the list with `process.list`.
  | { type: 'process'; session: string; processes: ProcessEntry[] }
  | { type: 'device.revoked'; deviceId: string }
  // Self-update progress and failure (ADR 0022), session-less like `device.revoked`: the daemon
  // reports each phase as it fetches, verifies, installs and restarts, or the reason it aborted.
  // Success has no event; the daemon exits and the device reads the new `hello.version`. While it
  // waits for busy sessions before the swap (`draining`, ADR 0048) it also names the `target`, how
  // many sessions are still `busy` and the time it goes ahead regardless (`until`, ISO 8601),
  // restated every half minute so a device that connects meanwhile sees it.
  | {
      type: 'update.progress';
      phase: UpdatePhase;
      target?: string;
      busy?: number;
      until?: string;
    }
  | { type: 'update.failed'; reason: UpdateFailReason }
  // Command runner (ADR 0026), session-less like the update events: the daemon streams a one-off
  // command's output as it arrives and reports its exit. `runId` names the run; nothing is logged.
  | { type: 'shell.output'; runId: string; stream: ShellStream; chunk: string }
  | {
      type: 'shell.exited';
      runId: string;
      code: number | null;
      signal: string | null;
      truncated: boolean;
    };

export type UpdatePhase = 'fetching' | 'verifying' | 'draining' | 'installing' | 'restarting';

export type ShellStream = 'stdout' | 'stderr';

export type UpdateFailReason =
  | 'bad_signature'
  | 'download_failed'
  | 'already_current'
  | 'unsupported'
  | 'disk_error';

const updatePhases: readonly UpdatePhase[] = [
  'fetching',
  'verifying',
  'draining',
  'installing',
  'restarting',
];
const updateFailReasons: readonly UpdateFailReason[] = [
  'bad_signature',
  'download_failed',
  'already_current',
  'unsupported',
  'disk_error',
];

const shellStreams: readonly ShellStream[] = ['stdout', 'stderr'];

const { isString, isInteger, isBoolean, isRecord, isOneOf, isOptional, isArrayOf } = guards;

// The manager tree's two row frames (ADR 0042 § 17).
const isTreeFrame = (v: Record<string, unknown>): boolean =>
  v['type'] === 'session.attention'
    ? isString(v['attention']) &&
      isOptional(v['lastStatus'], isString) &&
      isOptional(v['unreadSeq'], isInteger) &&
      isOptional(v['prWait'], (n): n is number => isInteger(n, 1))
    : isOptional(v['parent'], isString) &&
      isOptional(v['chain'], isBoolean) &&
      isOptional(v['down'], isBoolean) &&
      isOptional(v['wasUnder'], isString) &&
      isOptional(v['tier'], isString) &&
      isOptional(v['archived'], isBoolean);

const isProgress = (v: Record<string, unknown>): boolean =>
  isOneOf(v['phase'], updatePhases) &&
  isOptional(v['target'], isString) &&
  isOptional(v['busy'], isInteger) &&
  isOptional(v['until'], isString);

const is = (v: unknown): v is Ephemeral => {
  if (!isRecord(v)) return false;
  if (v['type'] === 'device.revoked') return isString(v['deviceId']);
  if (v['type'] === 'update.progress') return isProgress(v);
  if (v['type'] === 'update.failed') return isOneOf(v['reason'], updateFailReasons);
  if (v['type'] === 'shell.output') {
    return isString(v['runId']) && isOneOf(v['stream'], shellStreams) && isString(v['chunk']);
  }
  if (v['type'] === 'shell.exited') {
    return (
      isString(v['runId']) &&
      (v['code'] === null || isInteger(v['code'])) &&
      (v['signal'] === null || isString(v['signal'])) &&
      isBoolean(v['truncated'])
    );
  }
  if (!isString(v['session'])) return false;
  switch (v['type']) {
    case 'delta':
      return isInteger(v['forSeq'], 1) && isString(v['text']);
    case 'typing':
      return isString(v['deviceId']);
    case 'agent.status':
      return isOneOf(v['status'], ['thinking', 'tool', 'idle']);
    case 'agent.thinking':
      return isBoolean(v['active']) && isOptional(v['estimatedTokens'], isInteger);
    case 'agent.context':
      return isInteger(v['tokens']) && isString(v['model']) && isOptional(v['window'], isInteger);
    case 'vcs.changed':
      return isString(v['kind']);
    case 'session.context':
      return (
        isOptional(v['contextTokens'], isInteger) &&
        isString(v['contextLevel']) &&
        (v['ring'] === undefined || v['ring'] === true)
      );
    case 'session.attention':
    case 'session.parent':
      return isTreeFrame(v);
    case 'session.account':
      return summaryExtras.isExtras(v);
    case 'process':
      return isArrayOf(v['processes'], processMethods.isEntry);
    default:
      return false;
  }
};

export const ephemeral: { is: typeof is } = { is };
