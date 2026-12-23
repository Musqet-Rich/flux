import type { FluxEvent } from '@flux/protocol';
import type { ComputedRef, Ref } from 'vue';
import { computed, onScopeDispose, ref, shallowRef, toRaw, watch } from 'vue';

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
// The store holds only the newest events of the log and lets the rest go whatever is on screen
// (store/log-window.ts, ADR 0064), so the rows are kept here: those of the events held when the
// chat opened, each that has landed since, and those `older` reads back. Only this chat's rows
// are, never the events between them, so a chat whose rows are far apart costs no more.

const windowSize = 300;
const pageSize = 200;
// A chat opening with fewer rows than this, the events held being mostly another chat's, reads
// further back by itself, so the screen does not open near empty; at most `fillReads` times.
const fewRows = 50;
const fillReads = 8;
// The most reads one Show earlier makes once it has found any row.
const readsPerTap = 8;

// What the session screen reads of its log.
export type ChatLog = Pick<LogView, 'events' | 'facts'>;

// The log's events before a seq, towards another or back a page, joining on; none when there are
// none, or they could not be read.
export type Older = (before: number, to?: number) => Promise<FluxEvent[]>;

export interface RowWindow {
  timeline: ComputedRef<FluxEvent[]>;
  // Whether the open chat has rows before `timeline`; Show earlier brings them in.
  earlier: ComputedRef<boolean>;
  // Rows are being read back from the cache or the box.
  loading: ComputedRef<boolean>;
  showEarlier: () => Promise<boolean>;
  // Cuts the window back to the last `windowSize` rows, or to the last clear.
  trim: () => void;
  // Widens the window to take in the row with this seq, if the chat has it. Resolves to whether
  // the chat is still the one it was asked of.
  reveal: (seq: number) => Promise<boolean>;
  // Bumps when rows came in above by themselves.
  filled: Ref<number>;
}

export interface RowSource {
  log: () => ChatLog | undefined;
  // The open chat, and whether an event is a row of it.
  view: Ref<string | null>;
  isRow: (event: FluxEvent) => boolean;
  // The seq no row of the open chat comes before.
  start: () => number;
  older: Older;
}

// The seq of the last clear among a chat's rows, 0 with none: always so in a task's chat, since
// the marker is top-level.
const clearIn = (rows: readonly FluxEvent[]): number =>
  rows.findLast((row) => row.type === 'session.cleared')?.seq ?? 0;

// The rows kept: every one of the open chat from `from` to the end of the log, those on screen
// starting at `top`.
const useState = () => {
  const rows = shallowRef<FluxEvent[]>([]);
  const from = ref(0);
  const top = ref(0);
  // Bumps when they start over: another chat or log, or a log that has moved on too far to join.
  const opened = ref(0);
  const reads = ref(0);
  // The last clear among them.
  const clearedAt = ref(0);
  const above = computed(() => {
    const at = rows.value.findIndex((row) => row.seq >= top.value);
    return at === -1 ? rows.value.length : at;
  });
  return { rows, from, top, opened, reads, clearedAt, above };
};

const useKept = ({ log, isRow }: RowSource) => {
  const state = useState();
  const { rows, from, top, opened, reads, clearedAt, above } = state;
  const trim = (): void => {
    const row = rows.value[Math.max(0, rows.value.length - windowSize)];
    // With no rows, those still to land are shown, and those read back are above them.
    const next = (log()?.events.at(-1)?.seq ?? 0) + 1;
    top.value = Math.max(clearedAt.value, row?.seq ?? next);
    // Rows the store still has are kept for the next Show earlier; a read under way joins on to
    // the first one, so none goes before it is through.
    const keep = Math.min(top.value, log()?.events[0]?.seq ?? 0);
    if (reads.value > 0 || above.value === 0 || keep <= from.value) return;
    rows.value = rows.value.filter((kept) => kept.seq >= keep);
    from.value = keep;
  };
  return {
    ...state,
    trim,
    restart: (events: readonly FluxEvent[]): void => {
      rows.value = events.filter((event) => isRow(event));
      from.value = events[0]?.seq ?? 0;
      clearedAt.value = clearIn(rows.value);
      opened.value += 1;
      reads.value = 0;
      trim();
    },
    append: (events: readonly FluxEvent[]): void => {
      const landed = events.filter((event) => isRow(event));
      if (landed.length === 0) return;
      rows.value = [...rows.value, ...landed];
      const cleared = clearIn(landed);
      if (cleared === 0) return;
      clearedAt.value = cleared;
      top.value = cleared;
    },
    // Rows read back, which reach to `at`.
    prepend: (found: readonly FluxEvent[], at: number): void => {
      from.value = at;
      if (found.length > 0) rows.value = [...found, ...rows.value];
      if (clearedAt.value === 0) clearedAt.value = clearIn(found);
    },
  };
};

// Keeps them up with the log. Synchronous, so the store may let events go as soon as they have
// landed here, and so the edge and the rows move in one step: the screen's own watcher on the
// rows then sees a marker that lands as the first row, never inside the old window.
const useRows = (source: RowSource) => {
  const { log, view } = source;
  const kept = useKept(source);
  let last = 0;
  watch(
    [() => log()?.facts, view, () => log()?.events, () => log()?.events.length],
    ([facts, chat], [before, chatBefore]) => {
      const events = toRaw(log()?.events) ?? [];
      const first = events[0]?.seq ?? 0;
      const joins = first > 0 && last > 0 && first <= last + 1;
      // Gapless, so a seq is an index.
      if (joins && facts === before && chat === chatBefore)
        kept.append(events.slice(last + 1 - first));
      else kept.restart(events);
      last = events.at(-1)?.seq ?? 0;
    },
    { immediate: true, flush: 'sync' },
  );
  return kept;
};
type Rows = ReturnType<typeof useRows>;

// What a read back has so far: how many reads, how far, and the rows found.
interface Found {
  reads: number;
  at: number;
  rows: FluxEvent[];
}

// Reads back until `enough` or the chat's start, one caller at a time, then puts the rows in and
// calls `land`. Another chat or log opened meanwhile ends it, as does the screen going; it
// resolves to whether it was let finish.
const useReads = ({ isRow, start, older }: RowSource, { from, opened, reads, prepend }: Rows) => {
  let queue: Promise<void> = Promise.resolve();
  let gone = false;
  onScopeDispose(() => {
    gone = true;
  }, true);
  watch(
    opened,
    () => {
      queue = Promise.resolve();
    },
    { flush: 'sync' },
  );
  return async (enough: (found: Found) => boolean, land: () => void, to?: number) => {
    const asked = opened.value;
    const over = (): boolean => gone || opened.value !== asked;
    const step = async (found: Found): Promise<Found> => {
      if (over() || found.at <= Math.max(1, start()) || enough(found)) return found;
      const events = await older(found.at, to);
      const at = events[0]?.seq;
      if (at === undefined) return found;
      const more = [...events.filter((event) => isRow(event)), ...found.rows];
      return step({ reads: found.reads + 1, at, rows: more });
    };
    const run = async (): Promise<void> => {
      const found = await step({ reads: 0, at: from.value, rows: [] });
      if (over()) return;
      prepend(found.rows, found.at);
      land();
      reads.value -= 1;
    };
    const none: Found = { reads: 0, at: from.value, rows: [] };
    if (none.at <= Math.max(1, start()) || enough(none)) {
      land();
      return true;
    }
    reads.value += 1;
    queue = queue.then(run);
    await queue;
    return !over();
  };
};

export const useRowWindow = (source: RowSource): RowWindow => {
  const { start } = source;
  const kept = useRows(source);
  const { rows, from, top, opened, reads, clearedAt, above, trim } = kept;
  const read = useReads(source, kept);
  const filled = ref(0);
  // Once for each chat opened, whatever it finds.
  watch(
    opened,
    () => {
      const has = rows.value.length;
      if (from.value <= Math.max(1, start()) || has >= fewRows || clearedAt.value > 0) return;
      void read(
        (found) =>
          found.reads >= fillReads || has + found.rows.length >= fewRows || clearIn(found.rows) > 0,
        () => {
          trim();
          filled.value += 1;
        },
      );
    },
    { immediate: true },
  );
  return {
    timeline: computed(() => rows.value.slice(above.value)),
    earlier: computed(() => above.value > 0 || from.value > Math.max(1, start())),
    loading: computed(() => reads.value > 0),
    trim,
    showEarlier: () =>
      read(
        (found) =>
          above.value + found.rows.length >= pageSize ||
          (found.reads >= readsPerTap && above.value + found.rows.length > 0),
        () => {
          top.value = rows.value[Math.max(0, above.value - pageSize)]?.seq ?? top.value;
        },
      ),
    reveal: (seq) =>
      read(
        (found) => found.at <= seq,
        () => {
          if (rows.value.some((row) => row.seq === seq)) top.value = Math.min(top.value, seq);
        },
        seq,
      ),
    filled,
  };
};
