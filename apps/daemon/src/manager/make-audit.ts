import type { Audit, ManagerControlOptions } from './manager-types.ts';

// The four mutating verbs are audited to the TARGET session's log as `manager.acted` (ADR 0025 §4).
export const makeAudit =
  (options: ManagerControlOptions, actor: string): Audit =>
  (target, action, detail) => {
    options.emit(
      options.log.append(target, {
        type: 'manager.acted',
        payload: { actor, action, target, detail },
      }),
    );
  };
