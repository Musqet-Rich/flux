import { StartError } from '../start-error.ts';
import type { ServiceToRemove } from './service-to-remove.ts';

const whatChanged = (before: ServiceToRemove, now: ServiceToRemove): string | undefined => {
  if (now.otherService !== before.otherService) {
    return now.otherService === undefined
      ? 'the service of another fluxd is gone by now'
      : `the service in ${now.otherService} is of another fluxd by now`;
  }
  if ((now.service === undefined) !== (before.service === undefined)) {
    return now.service === undefined
      ? 'this fluxd has no service any more'
      : 'this fluxd has a service by now';
  }
  if (now.data !== before.data) return `the service has its data in ${now.data} by now`;
  // Nobody was asked about the sessions at work in it.
  return now.service?.state?.pid !== undefined && before.service?.state?.pid === undefined
    ? 'the service runs by now'
    : undefined;
};

// The person may have thought for long, so what they said yes to is held against what is there now.
export const refuseChanged = (before: ServiceToRemove, now: ServiceToRemove): void => {
  const changed = whatChanged(before, now);
  if (changed === undefined) return;
  throw new StartError(
    `${changed}, unlike when this began. Nothing was removed. Look at it, and then type the same again.`,
  );
};
