import { expect, test } from 'vitest';

import type { SessionRecord } from './create-session-store.ts';
import type { Context } from './supervisor-context.ts';
import { supervisorInterrupt } from './supervisor-interrupt.ts';

// The interrupt's state alone, for the step no supervisor run reaches but through a nudge
// sequence's own idle: a write starting a turn while a stop still waits for an earlier one to
// open, with no turn end between (create-session-supervisor-interrupt*.test.ts cover the rest).

const state = (harness: SessionRecord['harness']) => {
  const stops: number[] = [];
  const ctx: Parameters<typeof supervisorInterrupt.stop>[0] = {
    agent: { interrupt: () => void stops.push(1) } as unknown as Context['agent'],
    record: { harness } as unknown as SessionRecord,
    fromSend: true,
    started: false,
    ownEcho: 'go',
    interrupting: true,
    deferredStop: null,
    stopOnOpen: false,
    heldFor: null,
    echoable: null,
    sentSince: [],
    interruptGraceMs: 60_000,
  };
  return { ctx, stops };
};

test('with no echo, a write starting a turn drops a stop waiting for the last to open', () => {
  const { ctx, stops } = state('pi');
  supervisorInterrupt.stop(ctx);
  expect(ctx.deferredStop).not.toBeNull();
  supervisorInterrupt.wrote(ctx, 'again', false);
  supervisorInterrupt.opened(ctx);
  expect([stops.length, ctx.deferredStop, ctx.interrupting]).toEqual([0, null, false]);
});

test("a write starting a turn leaves a stop waiting for an earlier write's echo", () => {
  const { ctx, stops } = state('claude');
  ctx.echoable = 'go';
  supervisorInterrupt.stop(ctx);
  supervisorInterrupt.wrote(ctx, 'again', false);
  supervisorInterrupt.read(ctx, 'go');
  expect([stops.length, ctx.deferredStop]).toEqual([1, null]);
});

test('Claude echoes no slash command and Flux matches no write with images', () => {
  const { ctx } = state('claude');
  supervisorInterrupt.wrote(ctx, '/model opus', false);
  expect(ctx.echoable).toBeNull();
  supervisorInterrupt.wrote(ctx, 'look', true);
  expect(ctx.echoable).toBeNull();
  supervisorInterrupt.wrote(ctx, 'look', false);
  expect(ctx.echoable).toBe('look');
});

test("a turn's end or the agent's exit forgets whether its write is echoed", () => {
  const { ctx } = state('claude');
  supervisorInterrupt.wrote(ctx, 'go', false);
  supervisorInterrupt.ended(ctx);
  expect(ctx.echoable).toBeNull();
  supervisorInterrupt.wrote(ctx, 'go', false);
  supervisorInterrupt.exited(ctx);
  expect(ctx.echoable).toBeNull();
});
