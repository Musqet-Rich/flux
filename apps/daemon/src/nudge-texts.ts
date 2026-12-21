import { attachment } from '@flux/protocol';

// The words of a compaction sequence (ADR 0063 § 6), and which writes are commands. Kept in one
// place so the agent, the tests and the docs read the same text.

const thousands = (n: number): string => `${Math.round(n / 1000)}k`;

// Sent into the running turn once its context passes the threshold (ADR 0063 § 6.2): the turn goes
// on, and reports as usual if the session has a manager; Flux compacts when it ends.
const warning = (tokens: number): string =>
  `Flux: your context is ${thousands(tokens)} tokens, so Flux will compact it when this turn ends. Write what you need to carry on, including any question you are waiting on, to .flux/state.md now, then finish the turn as usual.`;

// The notes turn, for a compaction due with no warning sent (a write arriving while the session is
// over the threshold, or a turn that ended before one could be): the turn is the daemon's own.
const nudge = (tokens: number): string =>
  `Flux: your context is ${thousands(tokens)} tokens, so Flux will compact it when this turn ends. Write what you need to carry on, including any question you are waiting on, to .flux/state.md, then end your turn. Don't call flux_ask, flux_notify or flux_report in this turn.`;

const defaultFocus = 'read .flux/state.md first';

// Sent after a compaction a turn's end set off, when nothing is held to start the next turn:
// without it the session would sit idle mid-task (#135). It reports like any turn (ADR 0063 §
// 6.4), but an agent that compacted after its last report is told not to send it again, which
// would reach its manager twice.
const resume =
  'Flux: you have compacted. Read .flux/state.md and carry on with the task you were on. If you were waiting on an answer from the operator or a manager, or the task was done and reported before you compacted, end your turn without acting and without reporting it again; if you have a manager, a progress report saying so is enough.';

// The focus when the notes were not written in the nudge turn, so notes left by an earlier
// sequence are never read back as current.
const staleFocus =
  'notes in .flux/state.md, if any, were not updated before this compaction and may be out of date; trust this summary over them';

// A `chain` manager's auto-compact (ADR 0042 § 12) has no notes turn: its role already keeps the
// campaign state in a notes file, which carries what the compaction drops.
const managerFocus = 'keep the campaign state; read your notes file first';

// Refused during the notes and compact turns: the agent's ask, notify and report, and a plain
// manager's send, open and close.
const notNow = 'not now: write your notes to .flux/state.md and end your turn; Flux compacts then';

// Refused in a turn the harness started inside the sequence, and in one that starts after the
// compaction but before the held writes go out: only the ask, so no open ask sits behind them.
const notNowAsk =
  'not now: a compaction is under way; put the question in a notify, or ask after it';

// Commands that change a setting or only show something: never nudged, never the start of a
// sequence. `/compact` and `/clear` compact or empty the context. Any other slash command (a
// skill, `/loop`) does work, so it is a turn-starting write like any other.
const settingCommands = new Set([
  '/compact',
  '/clear',
  '/model',
  '/effort',
  '/config',
  '/cost',
  '/context',
  '/help',
  '/status',
  '/usage',
  '/permissions',
  '/memory',
  '/doctor',
  '/release-notes',
  '/output-style',
  '/statusline',
  '/fast',
]);

const commandOf = (text: string): string | null => {
  const match = /^\/\S+/u.exec(text.trim());
  return match === null ? null : match[0];
};

const isCommand = (text: string): boolean => commandOf(text) !== null;

// A held slash command goes out alone, before the held writes, so each stays a command.
const kindOf = (text: string): 'command' | 'write' => (isCommand(text) ? 'command' : 'write');

const isSetting = (text: string): boolean => settingCommands.has(commandOf(text) ?? '');

// The input a turn is sent, in tokens: four characters a token for text, and an image as the
// largest Anthropic documents (about 1,600 tokens) since the box does not measure it.
const imageTokens = 1600;

const estimate = (prompt: string, files: { mime: string; size: number }[]): number =>
  Math.ceil(prompt.length / 4) +
  files.filter((f) => attachment.isImage(f.mime, f.size)).length * imageTokens;

export const nudgeTexts: {
  warning: typeof warning;
  nudge: typeof nudge;
  defaultFocus: string;
  resume: string;
  staleFocus: string;
  managerFocus: string;
  notNow: string;
  notNowAsk: string;
  isCommand: typeof isCommand;
  kindOf: typeof kindOf;
  isSetting: typeof isSetting;
  estimate: typeof estimate;
} = {
  warning,
  nudge,
  defaultFocus,
  resume,
  staleFocus,
  managerFocus,
  notNow,
  notNowAsk,
  isCommand,
  kindOf,
  isSetting,
  estimate,
};
