import { DaemonError } from './daemon-error.ts';

// A control call the daemon never answered because it went away (a restart, a crash, a
// self-update): the connection closed or broke after it was made (`dropped`), or no daemon took
// it at all (`unreachable`). A wait (wait-again.ts) reconnects and asks again; any other tool
// says what happened instead of passing on a bare transport error, since a call with an effect
// (an ask, a notify, a send) may or may not have landed and must not be repeated blind.

// `unreachable` is a daemon not up yet (its socket gone or refusing); any other connect failure
// (a path too long, no permission) is `broken`, which no wait outlasts.
type Kind = 'dropped' | 'unreachable' | 'broken';

const notUpYet: ReadonlySet<unknown> = new Set(['ENOENT', 'ECONNREFUSED']);

class ControlLost extends DaemonError {
  readonly kind: Kind;

  constructor(kind: Kind, message: string) {
    super('internal', message);
    this.kind = kind;
  }
}

// What pr-control.ts answers a wait its daemon's stop cut short (the poller halted), word for word
// (mcp-control.test.ts holds them together): the connection is still open, but the daemon is
// going, so a client treats it as dropped.
const stopping = 'the daemon is stopping; ask again once it is back';

const dropped =
  'flux daemon closed without replying: it restarted or stopped during this call, so the call may not have completed; check before calling it again';

const kindOf = (error: unknown): Kind | null => (error instanceof ControlLost ? error.kind : null);

export const controlLost: {
  stopping: string;
  dropped: (message?: string) => DaemonError;
  unreachable: (error: NodeJS.ErrnoException) => DaemonError;
  kindOf: typeof kindOf;
  interrupted: (tool: string) => string;
} = {
  stopping,
  dropped: (message = dropped) => new ControlLost('dropped', message),
  unreachable: (error) =>
    new ControlLost(
      notUpYet.has(error.code) ? 'unreachable' : 'broken',
      `flux daemon unreachable: ${error.message}`,
    ),
  kindOf,
  // A wait that could not reconnect in its time: a plain result, not an error, for the agent to act on.
  interrupted: (tool) =>
    `The flux daemon restarted or stopped; the wait was interrupted and the daemon was not back in time to carry it on. Call ${tool} again.`,
};
