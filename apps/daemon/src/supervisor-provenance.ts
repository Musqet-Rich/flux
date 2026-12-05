import type { Context } from './supervisor-context.ts';
import { supervisorContext } from './supervisor-context.ts';
import type { SessionSupervisor } from './supervisor-types.ts';

// Turn provenance (ADR 0042 § 4) as the supervisor's callers read it: the running turn's sources,
// whether a write is still waiting for a turn, whether the agent called `flux_compact` in the turn
// (ADR 0055), whether the operator interrupted it (ADR 0049), and the writes in flight for a
// manager's read (ADR 0046).
const provenanceMethods = (
  ctx: Context,
): Pick<
  SessionSupervisor,
  'provenance' | 'unconsumed' | 'compacting' | 'interrupted' | 'inFlight'
> => ({
  provenance: () => supervisorContext.provenance.current(ctx),
  unconsumed: () => supervisorContext.provenance.hasUnconsumed(ctx),
  compacting: () => supervisorContext.provenance.paused(ctx),
  interrupted: () => supervisorContext.provenance.stopped(ctx),
  inFlight: () => {
    const step = ctx.sequence?.step() ?? null;
    return { ...supervisorContext.provenance.inFlight(ctx), ...(step === null ? {} : { step }) };
  },
});

export const supervisorProvenance: { methods: typeof provenanceMethods } = {
  methods: provenanceMethods,
};
