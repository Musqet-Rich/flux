import type {
  Device,
  FluxEvent,
  HarnessKind,
  ProcessEntry,
  RateWindow,
  RpcMethods,
  SessionSummary,
  Settings,
  Skill,
  Spend,
  UpdateFailReason,
  UpdatePhase,
} from '@flux/protocol';
import { reactive } from 'vue';

import type { Appearance } from '../appearance/appearance.ts';
import type { Connection, ConnectionStatus } from '../client/create-connection.ts';
import type { Storage } from '../client/create-memory-storage.ts';
import type { SessionLog } from '../client/create-session-log.ts';
import type { SocketFactory } from '../client/socket.ts';
import type { SoundName } from '../sound/notification-sounds.ts';
import type { Pairing } from './pairings.ts';
import type { SessionFacts } from './session-facts.ts';

// The log type the store's internals hold, passed on so the store modules reach it with the others.
export type { SessionLog };

// What the views see (architecture.md § PWA): one connection store and one view per opened
// session, all in a single reactive object so components can read it directly.

export type StorePhase = 'booting' | 'unpaired' | 'pairing' | 'paired';

// `unavailable` until the box offers a VAPID key, `off` until this device's subscription is
// stored on the box, `on` after that.
export type PushState = 'unavailable' | 'off' | 'on';

// The Enter that sends a message on this device (send-key.ts): alone, or with ⌘/Ctrl, ⌥ or ⇧.
export type SendKey = 'enter' | 'meta' | 'alt' | 'shift';

// The chord that moves between session tabs on this device (switch-key.ts), or none. Named by
// the modifiers held with ← and →, or ↑ and ↓ for `altUpDown`; `meta` is ⌘ on a Mac and Ctrl
// elsewhere, as for SendKey.
export type SwitchKey =
  | 'ctrlAlt'
  | 'altUpDown'
  | 'metaShift'
  | 'alt'
  | 'metaAlt'
  | 'meta'
  | 'shift'
  | 'off';

// The agent is inside a thinking block; the count is Claude's running estimate once reported.
export interface Thinking {
  estimatedTokens: number | null;
}

// The context window in use, from `agent.context` (the prompt size of the last model call).
// `window` is null when the box could not name the model's window (context-window.ts).
export interface SessionContext {
  tokens: number;
  window: number | null;
}

export interface LogView {
  // The newest of the log, gapless to its end: a window, not the whole (log-window.ts). The
  // array is replaced whenever its front moves, and appended to otherwise.
  events: FluxEvent[];
  // What the screen derives from the whole log reads these, not `events` (session-facts.ts).
  facts: SessionFacts;
  streaming: string;
  lastSeq: number;
  thinking: Thinking | null;
  // The context window in use, shown in the status bar for the open session; null until the
  // agent reports its first model call.
  context: SessionContext | null;
  // Bumps on every `vcs.changed` notice, so the changes screen knows to refetch.
  changes: number;
}

// Unsaved editor text, kept across navigation so leaving the editor loses nothing. Keyed by
// `session\0path`; `hash` is the file version the draft was typed over.
export interface Draft {
  hash: string;
  text: string;
}

// A file on the composer (ADR 0020): uploading from the moment it is added, `ready` once the
// box has it whole, `failed` with the reason otherwise. `key` is the chip's own id; `id` the
// box's, once `attach.begin` has answered. `preview` is an object URL of the local image.
export interface PendingAttachment {
  key: string;
  id: string | null;
  name: string;
  mime: string;
  size: number;
  image: boolean;
  preview: string | null;
  status: 'uploading' | 'ready' | 'failed';
  progress: number;
  error: string | null;
  // A file of a dropped message put back with its draft (dropped-drafts.ts): already on the box
  // and shown by that message's row, so taking the chip off leaves it there.
  kept?: boolean;
}

// The composer's unsent state per session: the text and the attachments, kept across
// navigation like an editor draft.
export interface ComposerDraft {
  text: string;
  attachments: PendingAttachment[];
  // The seq of the dropped write this draft was restored from (ADR 0042 § 20), sent as
  // `agent.send.draftOf` so every device clears the offer; absent on any other draft.
  draftOf?: number;
  // A message is on its way, which can take as long as the log's sync does. The draft's, not the
  // composer's, so leaving the screen and coming back does not offer to send it again.
  sending?: boolean;
}

// Where an error came from decides how long it stays (store-errors.ts): an `action` error goes
// on its own, a `connection` error waits for the condition to clear or a dismissal.
export type ErrorKind = 'action' | 'connection';

export interface StoreError {
  message: string;
  kind: ErrorKind;
}

// A daemon self-update in progress (ADR 0022). `target` is the version being installed, null when
// idle; `phase` follows the `update.progress` ephemerals; `failed` carries an `update.failed`
// reason. Success has no event: the channel drops, reconnect brings the new `hello.version`, and
// the store clears this back to idle. `drain` is set while the box waits for busy sessions before
// the swap (ADR 0048): how many are busy and when it goes ahead regardless.
export interface DaemonUpdate {
  target: string | null;
  phase: UpdatePhase | null;
  failed: UpdateFailReason | null;
  drain: { busy: number; until: string } | null;
}

// The last `daemon.checkUpdate` result (ADR 0021/0022): what the box discovered and its verify-
// only dry-run of that release. `latest === null` means the box could not check (offline, no
// published release), and the store also stores a `latest: null` sentinel when the daemon is too
// old to have the method at all — Settings shows "couldn't check for updates" for both. Null
// until Settings runs the first check.
export type UpdateCheck = RpcMethods['daemon.checkUpdate']['result'];

// One command in the operator command runner (ADR 0026). `output` is the interleaved stdout and
// stderr as it streamed (ANSI colour intact, rendered by the runner view), bounded so a runaway
// command cannot flood the DOM. `exit` is set once the process ends; `null` while it runs.
export interface RunnerRun {
  runId: string;
  command: string;
  output: string;
  exit: { code: number | null; signal: string | null; truncated: boolean } | null;
}

// The command runner's client-only scrollback (ADR 0026 § 3): kept in memory while the app is
// open, never persisted. `activeRunId` is the run in flight, or null when none is (the input is
// enabled only then — one run at a time).
export interface RunnerState {
  runs: RunnerRun[];
  activeRunId: string | null;
}

// A daemon this device is paired with, as the header's picker and Settings show it (ADR 0037):
// its pairing id and its name from `hello`, null until the first one.
export interface DaemonChoice {
  id: string;
  name: string | null;
}

// What the store keeps of one daemon while another is open (daemon-state.ts), so switching back
// finds its unsent text where it was left and its sessions and thumbnails on screen before its
// `hello` arrives, or while it cannot be reached.
export interface DaemonStash {
  drafts: Record<string, Draft>;
  composers: Record<string, ComposerDraft>;
  sessions: SessionSummary[];
  thumbs: Record<string, string>;
  thumbOwners: Map<string, Set<string>>;
}

export interface StoreState {
  phase: StorePhase;
  // Every daemon this device is paired with, and the one whose connection is open (null while
  // none is); the picker shows itself once there are two (ADR 0037).
  daemons: DaemonChoice[];
  activeDaemon: string | null;
  // The open daemon no longer knows this device (ADR 0037): it answered `not_paired`, or it is
  // present but never answered this device's handshake (`unanswered`, most likely revoked from
  // another device). The banner offers Forget; null while it knows the device.
  unknownDevice: 'not_paired' | 'unanswered' | null;
  status: ConnectionStatus;
  daemon: string | null;
  // The daemon's app version from `hello` (ADR 0021); null until connected, or when talking to a
  // daemon built before it sent one. Shown read-only in Settings; no update action yet.
  daemonVersion: string | null;
  // The box's home directory from `hello`, for showing its paths as `~/…`; null until connected,
  // or when talking to a daemon built before it sent one.
  home: string | null;
  // The box takes the two context thresholds in its settings (`hello.context`, ADR 0042 § 20);
  // false until connected and from a daemon before them, whose patch guard refuses the keys.
  contextSettings: boolean;
  // The box stamps `alert` on the live frames it would push for (`hello.alerts`, ADR 0042 § 13),
  // and the sound rings on that stamp alone; false until connected and from a daemon before it.
  alerts: boolean;
  // The box computes the tree rows' chip, `status:` line and unread seq (`hello.attention`, ADR
  // 0042 § 17), and the session tree reads `attention` alone; false until connected and from a
  // daemon before it, when an open ask reads as "needs you". Hosts pass it to SessionTree.
  attentionCapable: boolean;
  // The box takes the operator's tree calls (`hello.hierarchy`, ADR 0042 § 17):
  // `sessions.setParent` and `sessions.create`'s `parent`, which the PWA offers only while this
  // is true; false until connected and from a daemon whose chain gate is closed or predates it.
  hierarchy: boolean;
  // Sessions a manager made a Lead here could not adopt (ADR 0042 § 1: past its child cap, or
  // a manager to be placed by hand), each to that manager, for its Unassigned row's hint; this
  // device's own answer to `sessions.setParent`, so kept until the daemon switches.
  leftUnassigned: Record<string, string>;
  // The box takes `sessions.setPreview` and lists `previewUrl` (`hello.preview`, ADR 0044), so
  // the session panel shows its Preview tab; false until connected and from a daemon before it.
  preview: boolean;
  // The daemon self-update in progress, or idle (all null).
  update: DaemonUpdate;
  // The last update check Settings ran, or null before it opens (settings-actions.ts).
  updateCheck: UpdateCheck | null;
  error: StoreError | null;
  push: PushState;
  // The sound this device plays when the box would push (notification-sound.ts); `none` until
  // the operator picks one in Settings.
  sound: SoundName;
  // Which Enter sends a message on this device (send-key.ts); `meta` until the operator picks.
  sendKey: SendKey;
  // The chord that switches session tabs on this device (switch-key.ts); ⌃⌥ until the operator picks.
  switchKey: SwitchKey;
  // The chat's share of a wide screen while a side pane is open (split-at.ts, ADR 0033); half
  // until the divider is dragged.
  splitAt: number;
  // The sessions whose agents strip is folded on this device (folded-strips.ts); none until
  // the operator folds one.
  foldedStrips: string[];
  // The draft offers for dropped writes this device dismissed or restored (dropped-drafts.ts).
  dismissedDrafts: string[];
  sessions: SessionSummary[];
  // Harnesses the box can run, from `hello`; a daemon that predates the field has claude only.
  agents: HarnessKind[];
  rateWindows: RateWindow[];
  logs: Record<string, LogView>;
  drafts: Record<string, Draft>;
  composers: Record<string, ComposerDraft>;
  // Blob URLs of fetched image attachments by attachment id (attachment-actions.ts).
  thumbs: Record<string, string>;
  // The settings screen's data, fetched when it opens; null until then.
  devices: Device[];
  settings: Settings | null;
  // Box-side skills (protocol.md § 7 `skills.*`): the Settings editor and the composer's slash
  // autocomplete read this. Null until first fetched; `[]` when the daemon lacks the method or is
  // offline, so the UI degrades to no skills rather than hanging on "loading".
  skills: Skill[] | null;
  // The Spend page's reading (`spend.read`, ADR 0063 § 11, spend-actions.ts): null until the box
  // first answers, `none` from a daemon without the method (it answers `not_found`), which shows
  // no Spend page.
  spend: Spend | 'none' | null;
  // The open daemon's manual for the Help page (`manual.read`, ADR 0063 § 10, manual-actions.ts):
  // null until it first answers, `none` from a daemon without the method.
  manual: { markdown: string } | 'none' | null;
  // The shared folder's root on the box (ADR 0063 § 9, shared-actions.ts), from the latest
  // `shared.*` answer, so a path to it in the chat renders as a link: null until one has come,
  // and so always from a daemon without the methods, which then has no Shared tab.
  sharedRoot: string | null;
  // Each session's live processes (ADR 0063 § 14, process-actions.ts) by session id: absent until
  // read, from `process.list` or the latest `process` frame, oldest first; `none` from a daemon
  // without the registry (it answers `not_found`).
  processes: Record<string, ProcessEntry[] | 'none'>;
  // The operator command runner's ephemeral scrollback (ADR 0026).
  runner: RunnerState;
}

export interface StoreOptions {
  storage: Storage;
  // How the app looks on this device (ADR 0030), built by the browser before the store since it
  // is applied before anything is on screen; the store only carries it to the views.
  appearance: Appearance;
  socket: SocketFactory;
  // Resolves to the browser's PushSubscription JSON for `daemon`'s own service worker (ADR
  // 0037), so each daemon's pushes arrive and say which daemon they are from. With `prompt`
  // false it must not ask the user for permission (there is no gesture to ask under) and
  // resolves to null when it cannot subscribe silently; with `prompt` true it rejects with a
  // `ClientError` whose code says why (`push_unsupported`, `push_denied`, `push_no_worker`,
  // `push_failed`). Left out where push can never work (the dev server, a browser without it):
  // `state.push` then stays `unavailable` and the status bar offers nothing.
  subscribePush?: (vapidPublicKey: string, prompt: boolean, daemon: string) => Promise<unknown>;
  // Lets the push subscription of one daemon go (subscribe-push.ts): the browser forgets it and,
  // for a daemon's own worker, the worker too. Null names the root worker, where the one
  // subscription from before ADR 0037 lived. Left out where push can never work.
  forgetPush?: (daemon: string | null) => Promise<void>;
  // Plays a notification sound (sound/create-sound-player.ts); left out where the page has no
  // audio.
  playSound?: (name: SoundName) => void;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  // How long a present daemon may leave the handshake unanswered (create-connection.ts).
  handshakeTimeoutMs?: number;
  // Runs `fn` after `ms` and returns a cancel; defaults to setTimeout. Tests inject one they fire.
  schedule?: (fn: () => void, ms: number) => () => void;
}

// Shared by the store's modules; never exposed to views.
// A session's log while the store holds it, beside the view of it the screens read.
export interface OpenLog {
  log: SessionLog;
  // What a sync has applied so far, for the view once it is through (log-window.ts).
  staged: { events: FluxEvent[]; facts: SessionFacts };
  // The oldest event the screen still needs, null while none says.
  floor: number | null;
  // The cache's side (log-cache.ts): the prefix it is kept under, the events from the start of
  // the chunk still being filled, and the cancel of the write waiting on its delay.
  cache: string;
  unsaved: FluxEvent[];
  cancelWrite: (() => void) | null;
}

export interface StoreInternals {
  options: StoreOptions;
  state: StoreState;
  logs: Map<string, OpenLog>;
  // The session on screen, the one log kept once nothing else uses it; how many uses each
  // session's log has under way; and the small live fields of those let go (log-release.ts).
  screen: string | null;
  logUses: Map<string, number>;
  parked: Map<string, { log: SessionLog; view: LogView }>;
  connection: Connection | null;
  // The open daemon's pairing (pairings.ts), null while none is open.
  pairing: Pairing | null;
  // Whose callbacks are live (box-link.ts): the token of the adopted connection, so a pairing
  // under way beside it, or a connection being let go, changes nothing on screen.
  link: object | null;
  // The unsent drafts of each daemon not open now, by pairing id (daemon-switch.ts).
  stash: Map<string, DaemonStash>;
  // Forgets the open daemon (daemon-switch.ts) and opens another paired one, or lands on the
  // pair screen; `reason` is shown, if any. Set by createStore, since box-link.ts calls it on a
  // revocation and cannot import the module that opens connections.
  forget: (reason: string | null) => Promise<void>;
  // The tail of the daemon changes queued one after another (daemon-switch.ts).
  serial: Promise<unknown>;
  // Pulls a log up to date with the box (client/sync-session.ts), null while no daemon is open.
  sync: ((log: SessionLog) => Promise<void>) | null;
  vapidPublicKey: string | null;
  refreshing: Promise<void> | null;
  // The id the box gave this device at pairing; a `device.revoked` notice naming it unpairs.
  deviceId: string | null;
  // Cancels the auto-clear of the shown action error, if one is pending.
  errorTimer: (() => void) | null;
  // The standing connection error, kept while an action error covers it (store-errors.ts).
  connectionError: StoreError | null;
  // Cancels the quiet spell after a notification sound, while one is pending.
  soundHush: (() => void) | null;
  // The composer's files by chip key, off the reactive state (attachment-actions.ts).
  files: Map<string, File>;
  // Thumbnail fetches in flight or done, by attachment id, and which session each belongs to.
  thumbLoads: Map<string, Promise<void>>;
  thumbOwners: Map<string, Set<string>>;
  // Live events and ephemerals the adopted connection has delivered, for the resource meter's
  // events per second (ADR 0063 § 15); off the reactive state, so counting re-renders nothing.
  framesSeen: number;
}

// A fresh, empty state, before boot.
export const storeState = (): StoreState =>
  reactive({
    phase: 'booting',
    daemons: [],
    activeDaemon: null,
    unknownDevice: null,
    status: 'stopped',
    daemon: null,
    daemonVersion: null,
    home: null,
    contextSettings: false,
    alerts: false,
    attentionCapable: false,
    hierarchy: false,
    leftUnassigned: {},
    preview: false,
    update: { target: null, phase: null, failed: null, drain: null },
    updateCheck: null,
    error: null,
    push: 'unavailable',
    sound: 'none',
    sendKey: 'meta',
    switchKey: 'ctrlAlt',
    splitAt: 0.5,
    foldedStrips: [],
    dismissedDrafts: [],
    sessions: [],
    agents: ['claude'],
    rateWindows: [],
    logs: {},
    drafts: {},
    composers: {},
    thumbs: {},
    devices: [],
    settings: null,
    skills: null,
    spend: null,
    manual: null,
    sharedRoot: null,
    processes: {},
    runner: { runs: [], activeRunId: null },
  });
