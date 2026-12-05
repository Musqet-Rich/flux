import type { Delivery, DeliveryOptions } from './create-delivery.ts';
import { createDelivery } from './create-delivery.ts';
import type { RestartPause } from './restart-pause.ts';
import { restartPause } from './restart-pause.ts';
import { settleRestart } from './settle-restart.ts';

// Delivery (ADR 0042 §§ 7–8) opened with what a start does to it (§ 12): the deliveries pause it
// reads, and the restart's routing work (settle-restart.ts), which the daemon runs once its
// settling is done (open-services.ts `settle`).

export interface OpenedDelivery {
  delivery: Delivery;
  pause: RestartPause;
  restart: ReturnType<typeof settleRestart>;
}

export const openDelivery = (
  options: Omit<DeliveryOptions, 'pause'> & { recheck?: (interrupted: readonly string[]) => void },
): OpenedDelivery => {
  const pause = restartPause(options.db);
  const delivery = createDelivery({ ...options, pause });
  const restart = settleRestart({ ...options, pause, delivery });
  return { delivery, pause, restart };
};
