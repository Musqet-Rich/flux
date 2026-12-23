import type { FluxEvent } from '@flux/protocol';
import type { ComputedRef, Ref } from 'vue';
import { computed, ref, watch } from 'vue';

import { logWindow } from '../store/log-window.ts';
import type { LogView } from '../store/store-state.ts';

// The window over the open chat's rows. A chat renders the end of its rows, not all of them: a
// day's session runs to thousands, and every row is a Markdown tree in the DOM. `trim` cuts the
// window to the last `windowSize` rows, and the screen calls it when the operator is at the
// tail, so the window slides with new rows while they are read live and holds its top edge while
// the operator is scrolled up, so the rows they are reading are not removed under them. A
// cleared context is where the window opens (ADR 0034): main's window never reaches above the
// last `session.cleared` on its own, the rule reading "Context cleared" being its first row, so
// the screen starts as fresh as the agent did, and a clear landing while the operator reads
// history takes them to it. Show earlier widens it by `pageSize` a tap at a time, past the marker
// like any other row, a deliberate trade: the whole history in one tap is the DOM this exists to
// avoid, at the cost of a long scroll-back and of find-in-page over rows outside the window.
// `reveal` widens it to a given row so a reply chip can scroll to what it quotes, which can take
// in a lot of history for a quote from long ago; the next trim at the tail cuts it back. No
// virtualisation: the rows in the window are all in the DOM.
//
// The log itself is held only in part (store/log-window.ts, ADR 0064), so there are two edges:
// `top`, the seq the rows on screen start at, and the first event held, which `older` moves back
// when the rows wanted lie before it. `floor` is what the store must keep for this screen.

const windowSize = 300;
const pageSize = 200;
// A chat showing fewer rows than this, the events held being mostly another chat's, reads
// further back by itself, so the screen does not open near empty.
const fewRows = 50;
// The most reads one Show earlier makes once it has found any row.
const readsPerTap = 8;

// What the session screen reads of its log.
export type ChatLog = Pick<LogView, 'events' | 'facts'>;

// One chat's rows, main's or a task's, of the events held, and the seq of the last clear among
// them: 0 with none, and always 0 in a task's chat, since the marker is top-level.
export interface Chat {
  rows: FluxEvent[];
  clearedAt: number;
}

export type Older = (to?: number) => Promise<boolean>;

export interface RowWindow {
  timeline: ComputedRef<FluxEvent[]>;
  // Whether the open chat has rows before `timeline`; Show earlier brings them in.
  earlier: ComputedRef<boolean>;
  // Rows are being read back from the cache or the box.
  loading: ComputedRef<boolean>;
  // The oldest event the store must keep, null with no log.
  floor: ComputedRef<number | null>;
  showEarlier: () => Promise<void>;
  // Cuts the window back to the last `windowSize` rows, or to the last clear.
  trim: () => void;
  // Widens the window to take in the row with this seq, if the chat has it.
  reveal: (seq: number) => Promise<void>;
  // Bumps when rows came in above by themselves, the operator at the end of the chat.
  filled: Ref<number>;
  // Told whether the operator is at the end of the chat.
  follow: (atTail: boolean) => void;
}

export interface RowSource {
  log: () => ChatLog | undefined;
  chat: () => Chat;
  // The seq no row of the open chat comes before.
  start: () => number;
  older: Older;
}

// The rows held of the chat and where the window over them starts.
const useEdges = ({ log, chat, start }: RowSource) => {
  const top = ref(0);
  // The operator is scrolled up into the rows: none may go, however many come in below.
  const reading = ref(false);
  const first = computed(() => log()?.events[0]?.seq ?? 0);
  const last = computed(() => log()?.events.at(-1)?.seq ?? 0);
  const above = computed(() => {
    const at = chat().rows.findIndex((row) => row.seq >= top.value);
    return at === -1 ? chat().rows.length : at;
  });
  const trim = (): void => {
    reading.value = false;
    const { rows, clearedAt } = chat();
    const row = rows[Math.max(0, rows.length - windowSize)];
    top.value = Math.max(clearedAt, row?.seq ?? first.value);
  };
  // Synchronous, so the edge and the rows move in one step: the screen's own watcher on the rows
  // then sees a marker that lands as the first row, never inside the old window, and a
  // `select`'s trim and a test read the window in the same tick.
  watch(
    () => chat().clearedAt,
    (at) => {
      top.value = Math.max(top.value, at);
    },
    { immediate: true, flush: 'sync' },
  );
  // The log landing, or having moved on past the rows shown, opens the window at its end.
  watch(
    [first, () => log()?.facts],
    ([at, facts], [before, shown]) => {
      if (facts !== shown || (before ?? 0) === 0 || at > top.value) trim();
    },
    { immediate: true, flush: 'sync' },
  );
  return {
    top,
    reading,
    first,
    last,
    above,
    // Whether the chat may have rows before the events held.
    more: computed(() => first.value > Math.max(1, start())),
    // The events held are mostly another chat's, this one's few rows not the whole of it.
    few: computed(
      () => first.value > start() && chat().rows.length < fewRows && chat().clearedAt === 0,
    ),
    trim,
  };
};
type Edges = ReturnType<typeof useEdges>;

// Reads back until `enough`, one caller at a time for each chat, then calls `land` to move the window over what
// came. That is while the read still counts: once it does not, `floor` is the window's own again,
// and what lies before it is let go. Another chat opened meanwhile, or another log, ends it, and
// `land` is not called.
const useReads = ({ log, start, older }: RowSource, { more }: Edges) => {
  const reads = ref(0);
  let queue: Promise<void> = Promise.resolve();
  let turn = {};
  // A log's facts are its own for as long as it is held, so they say which log this is. What was
  // being read for the chat before is not waited for.
  watch(
    [() => log()?.facts, start],
    () => {
      turn = {};
      queue = Promise.resolve();
      reads.value = 0;
    },
    { flush: 'sync' },
  );
  const read = async (enough: () => boolean, land: () => void, to?: number): Promise<void> => {
    const asked = turn;
    const same = (): boolean => turn === asked;
    const step = async (): Promise<void> => {
      if (!same() || !more.value || enough()) return;
      if (await older(to)) await step();
    };
    if (!more.value || enough()) {
      land();
      return;
    }
    reads.value += 1;
    queue = queue.then(step);
    await queue;
    if (!same()) return;
    land();
    reads.value -= 1;
  };
  return { reads, read };
};
type Read = ReturnType<typeof useReads>['read'];

// Reads back for a chat with few rows among the events held, within a bound.
const useFill = ({ start }: RowSource, edges: Edges, read: Read): Ref<number> => {
  const { first, last, few, reading, trim } = edges;
  const filled = ref(0);
  const sparse = computed(() => few.value && last.value - first.value < logWindow.most / 2);
  watch(
    [sparse, start],
    ([wanted]) => {
      if (!wanted) return;
      void read(
        () => !sparse.value,
        () => {
          if (reading.value) return;
          trim();
          filled.value += 1;
        },
      );
    },
    { immediate: true },
  );
  return filled;
};

const useFloor = (
  { start }: RowSource,
  { top, reading, first, last, above, few, more }: Edges,
  reads: Ref<number>,
): ComputedRef<number | null> =>
  computed(() => {
    if (first.value === 0) return null;
    if (reads.value > 0) return 1;
    const bound = last.value - logWindow.most + 1;
    // The whole chat is held and shown: from its start, not its first row, or what lies between
    // would be let go and the chat seem to have more before it.
    if (!more.value && above.value === 0) return Math.max(start(), reading.value ? 1 : bound);
    // What was read back for a chat with few rows stays, or it would be read again at once.
    if (few.value) return Math.min(bound, reading.value ? top.value : bound);
    return reading.value ? top.value : Math.max(top.value, bound);
  });

export const useRowWindow = (source: RowSource): RowWindow => {
  const { chat } = source;
  const edges = useEdges(source);
  const { top, reading, first, above, more, trim } = edges;
  const { reads, read } = useReads(source, edges);
  return {
    // Always a copy: the chat's rows are one array that grows in place, and the screen's
    // watchers need a value that changes when it does.
    timeline: computed(() => chat().rows.slice(above.value)),
    earlier: computed(() => above.value > 0 || more.value),
    loading: computed(() => reads.value > 0),
    floor: useFloor(source, edges, reads),
    trim,
    showEarlier: async () => {
      reading.value = true;
      const had = above.value;
      let left = readsPerTap;
      await read(
        () => {
          left -= 1;
          return above.value >= pageSize || (left < 0 && above.value > had);
        },
        () => {
          // A row that landed meanwhile, at the tail, had the window trimmed.
          reading.value = true;
          top.value = chat().rows[Math.max(0, above.value - pageSize)]?.seq ?? top.value;
        },
      );
    },
    reveal: async (seq) => {
      reading.value = true;
      await read(
        () => first.value <= seq,
        () => {
          reading.value = true;
          if (chat().rows.some((row) => row.seq === seq)) top.value = Math.min(top.value, seq);
        },
        seq,
      );
    },
    filled: useFill(source, edges, read),
    follow: (atTail) => {
      reading.value = !atTail;
    },
  };
};
