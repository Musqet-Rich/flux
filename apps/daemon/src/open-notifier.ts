import { answersOperator } from './answers-operator.ts';
import type { Notifier, NotifierOptions } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import type { Presence } from './create-presence.ts';
import { createPresence } from './create-presence.ts';
import type { SupervisorPool } from './create-supervisor-pool.ts';
import type { Services } from './open-services.ts';

// The daemon's push notifier as the composition root opens it (create-daemon.ts), with the
// presence it reads (ADR 0049), which the RPC handlers and the device channels feed.
export type { Notifier } from './create-notifier.ts';
export type { Presence } from './create-presence.ts';

// Which push triggers the operator has left on; read per event so a change applies at once.
const notifyEnabled =
  (services: Services): NonNullable<NotifierOptions['enabled']> =>
  (kind) => {
    const flux = services.settings.get();
    if (kind === 'ask') return flux.notifyOnAsk;
    return kind === 'idle' ? flux.notifyOnIdle : flux.notifyOnDone;
  };

// The operator's toggles, read per event, the context tracker's line for an idle push (ADR 0042
// § 20), the router's phone rule for a routed box (§ 13), and whether each turn answers the
// operator and whether a device shows its session, so an operator turn's reply is its status
// (ADR 0049). The supervisor pool is built after the notifier, so it is reached through a getter.
export const openNotifier = async (
  services: Services,
  subject: string,
  pool: () => SupervisorPool,
): Promise<{ notifier: Notifier; presence: Presence }> => {
  const presence = createPresence();
  const notifier = await createNotifier({
    push: services.push,
    subject,
    enabled: notifyEnabled(services),
    idleNote: services.context.idleNote,
    rule: services.router.judge,
    answering: answersOperator(pool),
    viewing: presence.viewing,
  });
  return { notifier, presence };
};
