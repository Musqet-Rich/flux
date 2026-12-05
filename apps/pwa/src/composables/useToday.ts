import type { ComputedRef } from 'vue';
import { computed, onScopeDispose, ref } from 'vue';

// The current time, refreshed just after each local midnight, for message stamps that drop the
// date only for today's messages (message-time.ts): without it a timeline left open overnight
// would show yesterday's messages as bare times. A phone freezes timers while the app sleeps,
// so the midnight timer can fire hours late; coming back into view or focus re-reads the clock
// and re-arms it, which also picks up a clock or time-zone change (message-time.ts then drops its
// cached formatters, which keep the zone they were built in). `now` only moves when the day or zone
// does, so an alt-tab does not re-render every bubble. One timer and one pair of listeners
// serve every bubble; they start with the first user and stop with the last.

const zoneNow = (): string => new Intl.DateTimeFormat().resolvedOptions().timeZone;

const now = ref(new Date());
let zone = zoneNow();
let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const refresh = (): void => {
  clearTimeout(timer);
  const current = new Date();
  const currentZone = zoneNow();
  const zoneChanged = currentZone !== zone;
  zone = currentZone;
  // toDateString is the local calendar date in the current zone.
  if (zoneChanged || current.toDateString() !== now.value.toDateString()) now.value = current;
  const midnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
  // A second past midnight, so a timer that fires a little early still lands on the new day.
  timer = setTimeout(refresh, midnight.getTime() - current.getTime() + 1000);
};

const onVisible = (): void => {
  if (document.visibilityState === 'visible') refresh();
};

const start = (): void => {
  refresh();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', refresh);
};

const stop = (): void => {
  clearTimeout(timer);
  timer = undefined;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('focus', refresh);
};

export const useToday = (): ComputedRef<Date> => {
  if (users === 0) start();
  users += 1;
  onScopeDispose(() => {
    users -= 1;
    if (users === 0) stop();
  });
  return computed(() => now.value);
};
