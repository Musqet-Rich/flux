<script setup lang="ts">
import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue';

import { useWhenConnected } from '../composables/useWhenConnected.ts';
import type { Store } from '../store/create-store.ts';
import Icon from './Icon.vue';
import { processAge } from './process-age.ts';

// The session panel's Processes tab (ADR 0063 § 14): the live processes the session's agent
// started, oldest first, as the box's registry last sampled them, each with its command line, pid
// and age, and a Stop behind one confirm. The list is read when the tab opens and after each reconnect, then kept by
// the `process` frames, so a process that starts shows and one that exits leaves within the box's
// sampling interval. The box cannot tell the agent's own tool servers (its MCP servers, a
// language server) from its work, so Stop first asks, under the row, naming the command and
// warning that stopping a tool server can break the agent; the confirm sends one `process.stop`
// and waits on it, the buttons held meanwhile, and the row goes once the box answers that the
// process is gone. A session with none shows an empty
// list, said in words; a daemon without the registry says so.

// `paned`: beside the chat on a wide screen (ADR 0033), where a Back to it has nothing to do.
const props = defineProps<{ store: Store; session: string; paned?: boolean }>();
defineEmits<{ back: [] }>();

// Ages are whole minutes at the finest, so a clock this coarse keeps them true.
const tickMs = 15_000;
const now = ref(Date.now());
const timer = setInterval(() => {
  now.value = Date.now();
}, tickMs);
onScopeDispose(() => {
  clearInterval(timer);
});

const refresh = (): void => {
  void props.store.refreshProcesses(props.session);
};
useWhenConnected(() => props.store.state.status, refresh);

const list = computed(() => props.store.state.processes[props.session]);
const rows = computed(() => {
  const l = list.value;
  if (!Array.isArray(l)) return [];
  return l.map(({ pid, command, started }) => ({
    pid,
    command,
    started,
    age: processAge.format(started, now.value),
  }));
});
// Each frame restates the list, so the ages are measured from when it last came.
watch(list, () => {
  now.value = Date.now();
});

// The row whose Stop is asking, one at a time, by pid and start time, so a reused pid, or another
// session's process once the tab shows that one, never opens already asking.
const asking = ref<string | null>(null);
const keyOf = (row: { pid: number; started: string }): string =>
  `${String(row.pid)}@${row.started}`;
watch(
  () => props.session,
  () => {
    asking.value = null;
    refresh();
  },
);
// The focus follows the confirm: to its Cancel when it opens, back to the row's Stop when it is
// cancelled, and to the tab's title once the row it was on has gone.
const root = ref<HTMLElement | null>(null);
const focus = async (selector: string): Promise<void> => {
  await nextTick();
  root.value?.querySelector<HTMLElement>(selector)?.focus();
};
const ask = (key: string): void => {
  asking.value = key;
  void focus('.confirm .cancel');
};
const cancel = (pid: number): void => {
  asking.value = null;
  void focus(`[aria-label="Stop process ${String(pid)}"]`);
};
const stopping = reactive(new Set<number>());
const stop = async (pid: number): Promise<void> => {
  if (stopping.has(pid)) return;
  stopping.add(pid);
  const done = await props.store.stopProcess(props.session, pid);
  stopping.delete(pid);
  if (done) void focus('.title');
};
</script>

<template>
  <section ref="root" class="processes">
    <div class="toolbar">
      <button
        v-if="!paned"
        type="button"
        class="secondary icon-only"
        aria-label="Back to session"
        title="Back to session"
        @click="$emit('back')"
      >
        <Icon name="back" />
      </button>
      <span class="title" tabindex="-1">Processes</span>
    </div>
    <p v-if="store.state.daemon === null" class="empty">Connecting to the box…</p>
    <p v-else-if="list === 'none'" class="empty">
      This box's daemon keeps no list of processes; update it to see one.
    </p>
    <p v-else-if="list === undefined" class="empty">Loading…</p>
    <p v-else-if="rows.length === 0" class="empty">No processes running.</p>
    <ul v-else class="list" aria-label="Processes">
      <li v-for="row in rows" :key="keyOf(row)" class="row">
        <div class="what">
          <code class="command" :title="row.command">{{ row.command }}</code>
          <span class="meta"
            >pid {{ row.pid }}<template v-if="row.age !== ''"> · {{ row.age }}</template></span
          >
        </div>
        <button
          v-if="asking !== keyOf(row)"
          type="button"
          class="secondary stop"
          :aria-label="`Stop process ${String(row.pid)}`"
          @click="ask(keyOf(row))"
        >
          Stop
        </button>
        <div
          v-else
          class="confirm"
          role="group"
          :aria-label="`Confirm stopping process ${String(row.pid)}`"
        >
          <p class="question">
            Stop <code>{{ row.command }}</code>? If it is one of the agent's tool servers (an MCP
            server or a language server), stopping it can break the agent.
          </p>
          <div class="actions">
            <button
              type="button"
              class="secondary cancel"
              :disabled="stopping.has(row.pid)"
              @click="cancel(row.pid)"
            >
              Cancel
            </button>
            <button
              type="button"
              class="danger"
              :disabled="stopping.has(row.pid)"
              @click="stop(row.pid)"
            >
              {{ stopping.has(row.pid) ? 'Stopping…' : 'Stop process' }}
            </button>
          </div>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.processes {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.toolbar {
  flex: none;
  display: flex;
  gap: 0.5rem;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

.title {
  outline: none;
  flex: 1;
  min-width: 0;
  color: var(--muted);
}

.empty {
  color: var(--muted);
  text-align: center;
  margin: 2rem 1rem;
}

.list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--border);
}

/* The command takes what the Stop leaves, two lines at most on a phone, the whole in its title. */
.what {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.command {
  font-family: var(--font-code);
  font-size: 0.85rem;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
}

.meta {
  color: var(--muted);
  font-size: 0.8rem;
}

.stop {
  flex: none;
}

/* The confirm takes the row's full width under the command, so it reads on a 360 px phone. */
.confirm {
  flex: 1 0 100%;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.6rem 0.75rem;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}

.question {
  margin: 0;
  overflow-wrap: anywhere;
}

.question code {
  font-family: var(--font-code);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.danger {
  background: var(--danger);
  color: var(--accent-fg);
}
</style>
