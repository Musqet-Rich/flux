import { answersOperator } from './answers-operator.ts';
import { boxPush } from './box-push.ts';
import type { Notifier, NotifierOptions } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import type { Presence } from './create-presence.ts';
import { createPresence } from './create-presence.ts';
import type { PushSchedule, PushScheduleOptions } from './create-push-schedule.ts';
import { createPushSchedule } from './create-push-schedule.ts';
import type { SupervisorPool } from './create-supervisor-pool.ts';
import type { Services } from './open-services.ts';

// The daemon's push notifier as the composition root opens it (create-daemon.ts), with the
// presence it reads (ADR 0049), which the RPC handlers and the device channels feed, and the push
// schedule that times its pushes (ADR 0060 § 2), which a device naming a session in `presence.set`
// tells that the session was seen.
export type { Notifier } from './create-notifier.ts';
export type { Presence } from './create-presence.ts';
export type { PushSchedule } from './create-push-schedule.ts';

// What runs the schedule's periodic tick; a test passes its own.
export type PushEvery = NonNullable<PushScheduleOptions['every']>;

// Which push triggers the operator has left on; read per event so a change applies at once.
const notifyEnabled =
  (services: Services): NonNullable<NotifierOptions['enabled']> =>
  (kind) => {
    const flux = services.settings.get();
    if (kind === 'ask') return flux.notifyOnAsk;
    return kind === 'idle' ? flux.notifyOnIdle : flux.notifyOnDone;
  };

// The operator's toggles, read per event, the router's phone rule for a routed box (ADR 0042
// § 13), and whether each turn answers the
// operator and whether a device shows its session, so an operator turn's reply is its status
// (ADR 0049). The supervisor pool is built after the notifier, so it is reached through a getter.
// The box's own pushes (`notifier.push`) go through the schedule too (box-push.ts).
export const openNotifier = async (
  services: Services,
  subject: string,
  pool: () => SupervisorPool,
  every?: PushEvery,
): Promise<{ notifier: Notifier; presence: Presence; pushes: PushSchedule }> => {
  const presence = createPresence(Date.now, (session) => {
    pushes.cancel(session);
  });
  const pushes = createPushSchedule({
    pending: services.push.pending,
    settings: services.settings.get,
    send: (message) => sender.push(message),
    routedChild: services.router.routedChild,
    ...(every === undefined ? {} : { every }),
  });
  const sender = await createNotifier({
    push: services.push,
    subject,
    enabled: notifyEnabled(services),
    rule: services.router.judge,
    answering: answersOperator(pool),
    viewing: presence.viewing,
    timing: pushes,
    pagesDown: services.delivery.pagesDown,
  });
  const notifier: Notifier = { ...sender, push: boxPush(pushes.offer) };
  return { notifier, presence, pushes };
};
