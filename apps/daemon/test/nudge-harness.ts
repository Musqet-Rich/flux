import type { FluxSettings } from '@flux/protocol';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCommentStore } from '../src/create-comment-store.ts';
import type { ContextTracker } from '../src/create-context-tracker.ts';
import { createContextTracker } from '../src/create-context-tracker.ts';
import { createHeldStore } from '../src/create-held-store.ts';
import type { SequenceLimits } from '../src/sequence-run.ts';
import { sequenceRun } from '../src/sequence-run.ts';
import type { SessionHarness } from './session-harness.ts';
import { sessionHarness } from './session-harness.ts';

// The session harness with the nudge sequence wired (ADR 0042 § 20): the real supervisor, Claude
// adapter, tracker and held-write store, against the fake agent replaying a real capture by kind
// (its `/compact` turns for `/compact` inputs, its other turns for the rest), with every input the
// agent read and every rise the tracker offered the router collected (it pushes nothing, ADR
// 0060 § 1). `times` shortens the sequence's step and command limits, the settle window and the
// interrupt grace. The stores are stateless over the one database, so the ones returned are the
// supervisor's in all but identity.

export interface NudgeHarness extends SessionHarness {
  held: ReturnType<typeof createHeldStore>;
  comments: ReturnType<typeof createCommentStore>;
  // Each `routeHigh` call: session, level, tokens, and whether it was a sequence's failure.
  routed: [string, string, number, boolean][];
  sent: () => unknown[];
  tracker: () => ContextTracker | null;
}

export const nudgeSettings: FluxSettings = {
  reposDir: '/r',
  defaultHarness: 'claude',
  notifyOnAsk: true,
  notifyOnIdle: true,
  notifyOnDone: true,
  contextHighTokens: 15_000,
  contextRedTokens: 300_000,
};

const fixture = (name: string): string =>
  fileURLToPath(new URL(`./fixtures/claude/${name}.jsonl`, import.meta.url));

const lines = (path: string): unknown[] =>
  (existsSync(path) ? readFileSync(path, 'utf8') : '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l): unknown => JSON.parse(l));

export const nudgeHarness = async (
  name: string,
  env: NodeJS.ProcessEnv = {},
  settings = nudgeSettings,
  times: { limits?: SequenceLimits; settleMs?: number; interruptGraceMs?: number } = {},
): Promise<NudgeHarness> => {
  const inputs = join(mkdtempSync(join(tmpdir(), 'flux-nudge-')), 'inputs.jsonl');
  const routed: NudgeHarness['routed'] = [];
  let tracker: ContextTracker | null = null;
  const build = (sessions: Parameters<typeof createContextTracker>[0]['sessions']) => {
    tracker = createContextTracker({ sessions, settings: { get: () => settings } });
    tracker.connect({
      emitEphemeral: () => {},
      routeHigh: (session, level, tokens, failed = false) => {
        routed.push([session, level, tokens, failed]);
        return false;
      },
    });
    return tracker;
  };
  const env0 = { FLUX_FAKE_FIXTURE: fixture(name), FLUX_FAKE_BY_KIND: '1' };
  const h = await sessionHarness(
    { ...env0, FLUX_FAKE_INPUTS_FILE: inputs, ...env },
    undefined,
    undefined,
    build,
    (db) => ({
      held: createHeldStore(db),
      comments: createCommentStore(db),
      settings: { get: () => settings },
      // Unwarned unless a test asks (sequence-run.ts `warns`): most cases test the held-write path.
      sequenceLimits: times.limits ?? { ...sequenceRun.defaultLimits, warns: false },
      ...(times.settleMs === undefined ? {} : { settleMs: times.settleMs }),
      ...(times.interruptGraceMs === undefined ? {} : { interruptGraceMs: times.interruptGraceMs }),
    }),
  );
  return {
    ...h,
    held: createHeldStore(h.db),
    comments: createCommentStore(h.db),
    routed,
    // What the agent has read so far, in order.
    sent: (): unknown[] => lines(inputs),
    tracker: (): ContextTracker | null => tracker,
  };
};
