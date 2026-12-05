import type { ComputedRef } from 'vue';
import { computed, onScopeDispose, ref } from 'vue';

// The current time, refreshed just after each local midnight, for message stamps that drop the
// date only for today's messages (message-time.ts): without it a timeline left open overnight
// would show yesterday's messages as bare times. One timer serves every bubble; it starts with
// the first user and stops when the last one unmounts.

const now = ref(new Date());
let users = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const schedule = (): void => {
  const current = new Date();
  const midnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
  // A second past midnight, so a timer that fires a little early still lands on the new day.
  timer = setTimeout(
    () => {
      now.value = new Date();
      schedule();
    },
    midnight.getTime() - current.getTime() + 1000,
  );
};

export const useToday = (): ComputedRef<Date> => {
  if (users === 0) {
    now.value = new Date();
    schedule();
  }
  users += 1;
  onScopeDispose(() => {
    users -= 1;
    if (users === 0) {
      clearTimeout(timer);
      timer = undefined;
    }
  });
  return computed(() => now.value);
};
