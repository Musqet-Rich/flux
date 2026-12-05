import { guards } from '@flux/protocol';

// MCP progress notifications while a tool call runs (friction 16). Claude Code's MCP client drops
// a call that sends nothing for 30 minutes, unless the request carried `params._meta.progressToken`
// and the server sends `notifications/progress` for it: each one resets that timer
// (resetTimeoutOnProgress). So a call that names a token gets one a minute, `progress` counting up
// from 1 and no `total`, until it settles or is cancelled. A call with no token gets nothing.

const { isString, isRecord } = guards;

const everyMs = 60_000;

// The request's progress token, a string or a number, or undefined when it names none.
const tokenOf = (params: Record<string, unknown>): string | number | undefined => {
  const meta = params['_meta'];
  const token = isRecord(meta) ? meta['progressToken'] : undefined;
  return isString(token) || typeof token === 'number' ? token : undefined;
};

// Starts the heartbeat for one call. It stops when `signal` aborts (the call cancelled) or when the
// returned function is called (the call settled); either is safe to come twice.
const start = (
  params: Record<string, unknown>,
  write: (line: string) => void,
  signal: AbortSignal,
): (() => void) => {
  const progressToken = tokenOf(params);
  if (progressToken === undefined) return () => {};
  let progress = 0;
  const timer = setInterval(() => {
    progress += 1;
    const note = { progressToken, progress };
    write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: note })}\n`,
    );
  }, everyMs);
  timer.unref();
  const stop = (): void => {
    clearInterval(timer);
  };
  signal.addEventListener('abort', stop, { once: true });
  return () => {
    stop();
    signal.removeEventListener('abort', stop);
  };
};

export const mcpProgress: { start: typeof start; everyMs: number } = { start, everyMs };
