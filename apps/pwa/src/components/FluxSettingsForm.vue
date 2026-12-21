<script setup lang="ts">
import type { FluxSettings, HarnessKind } from '@flux/protocol';
import { computed, ref, watch } from 'vue';

import { useWhenConnected } from '../composables/useWhenConnected.ts';
import type { Store } from '../store/create-store.ts';
import { version as appVersion } from '../version.ts';
import ContextThresholds from './ContextThresholds.vue';
import Icon from './Icon.vue';
import MuteControl from './MuteControl.vue';
import QuietPushes from './QuietPushes.vue';
import { settingsIndex } from './settings-index.ts';

// The box's runtime settings as a form, and the environment-only values as read-only rows.
// The form is a copy of what the box last sent; Save sends the whole copy back. `visible` is
// the settings search's answer (SettingsView): each field and read-only block shows while its
// id is in it, and Save while any of the form's fields does.

const props = defineProps<{ store: Store; visible: ReadonlySet<string> | null }>();

const show = (id: string): boolean => settingsIndex.isShown(props.visible, id);
// The routing kill switch (ADR 0042 § 15) only from a box that takes the tree calls
// (`hello.hierarchy`): an older one, or one with its chain gate closed, refuses the key.
const routing = computed(() => props.store.state.hierarchy);
// The ask-tool switch only from a box that sends it: an older one's patch guard refuses the key.
const askTool = computed(() => props.store.state.settings?.flux.askTool !== undefined);
// Quiet hours and the mute (ADR 0060 § 3) only from a box that sends them, for the same reason.
// The active window and the push delay are unread since ADR 0061 § 4, so never shown or sent.
const quiet = computed(() => props.store.state.settings?.flux.quietHours !== undefined);
const quietProblem = ref<string | null>(null);
const formShown = computed(
  () =>
    ['flux-repos', 'flux-harness', 'flux-notify', 'flux-context'].some((id) => show(id)) ||
    (show('flux-routing') && routing.value) ||
    (show('flux-quiet') && quiet.value) ||
    (show('flux-ask-tool') && askTool.value),
);
// The context thresholds (ADR 0042 § 20) only from a box that takes them (`hello.context`): an
// older one's patch guard refuses the keys.
const thresholds = computed(() => props.store.state.contextSettings);
const thresholdProblem = ref<string | null>(null);

const form = ref<FluxSettings | null>(null);
const busy = ref(false);

const stored = computed(() => props.store.state.settings?.flux ?? null);
const env = computed(() => {
  const e = props.store.state.settings?.env;
  return e === undefined
    ? []
    : [
        { name: 'Relay', value: e.relayUrl },
        { name: 'Data directory', value: e.dataDir },
        { name: 'Daemon', value: e.daemonName },
        { name: 'Push subject', value: e.pushSubject },
        { name: 'Claude command', value: e.claudeCommand },
      ];
});

// Read-only version rows (ADR 0021): this app's own build version, and the daemon's from `hello`
// (`unknown` for a daemon built before it sent one).
const versions = computed(() => [
  { name: 'Daemon version', value: props.store.state.daemonVersion ?? 'unknown' },
  { name: 'App version', value: appVersion },
]);

// Self-update (ADR 0021/0022). On open the box runs `daemon.checkUpdate`: it discovers the newest
// published release and dry-run verifies it WITHOUT applying. The button installs that release,
// and is offered ONLY when the box found a newer, floor-satisfying release AND its own verify
// passed — a release that failed verify is shown but never installable, and a box that could not
// check (offline, no release, or a daemon too old to have the method) degrades to a quiet notice.
// While installing, `update` follows the progress ephemerals; on success the reconnect clears it.
const update = computed(() => props.store.state.update);
const inProgress = computed(() => update.value.target !== null);
// While the box waits for busy sessions (ADR 0048): how many, and the time it goes ahead anyway.
const drainLabel = (drain: { busy: number; until: string }): string => {
  const at = new Date(drain.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const sessions = drain.busy === 1 ? '1 busy session' : `${drain.busy} busy sessions`;
  return `waiting for ${sessions} to finish, at the latest until ${at}`;
};
const phaseLabel = computed(() => {
  const { phase, drain } = update.value;
  if (phase === 'draining' && drain !== null) return drainLabel(drain);
  return phase ?? 'starting';
});
const draining = computed(() => update.value.phase === 'draining' && update.value.failed === null);
const updateNow = async (): Promise<void> => {
  await props.store.updateNow();
};

// A flat view so the template narrows on `kind` alone and never reaches into a union member.
interface CheckView {
  kind: 'unavailable' | 'up-to-date' | 'available';
  label: string;
  version: string;
  verified: boolean;
}

const availableLabel = (version: string, verified: boolean, reason: string | undefined): string =>
  verified
    ? `Update available: ${version} · verified`
    : `Update available: ${version} · cannot verify (${reason ?? 'unknown'})`;

const checkView = computed((): CheckView | null => {
  const c = props.store.state.updateCheck;
  if (c === null) return null;
  if (c.latest === null) return { kind: 'unavailable', label: '', version: '', verified: false };
  if (c.available) {
    const verified = c.verified === true;
    return {
      kind: 'available',
      label: availableLabel(c.latest, verified, c.reason),
      version: c.latest,
      verified,
    };
  }
  return {
    kind: 'up-to-date',
    label: `Up to date (${c.current})`,
    version: c.latest,
    verified: false,
  };
});
const showUpdate = computed(() => inProgress.value || checkView.value !== null);

// Only ever install a release the box found AND verified itself: the button is already disabled
// otherwise, and this guard makes that non-bypassable (security: never apply an unverified target).
const startUpdate = async (): Promise<void> => {
  const c = props.store.state.updateCheck;
  if (c === null || c.latest === null || !c.available || c.verified !== true) return;
  await props.store.updateDaemon(c.latest);
};
const retryUpdate = async (): Promise<void> => {
  const target = update.value.target;
  if (target === null) return;
  await props.store.updateDaemon(target);
};

useWhenConnected(
  () => props.store.state.status,
  () => {
    void props.store.checkUpdate();
  },
);

const fields = [
  'reposDir',
  'defaultHarness',
  'notifyOnAsk',
  'notifyOnIdle',
  'notifyOnDone',
  'contextHighTokens',
  'contextRedTokens',
  'contextDenyTokens',
  'routing',
  'askTool',
  'quietHours',
] as const;
// Quiet hours is an object, so fields compare by value.
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// A field follows the box only while it has no unsaved edit (see HarnessConfigEditor).
watch(
  stored,
  (next, previous) => {
    if (next === null) {
      form.value = null;
      return;
    }
    const current = form.value;
    if (current === null || previous === null || previous === undefined) {
      form.value = { ...next };
      return;
    }
    for (const field of fields) {
      if (same(current[field], previous[field])) Object.assign(current, { [field]: next[field] });
    }
  },
  { immediate: true },
);

const changed = computed((): Partial<FluxSettings> => {
  const current = form.value;
  const base = stored.value;
  if (current === null || base === null) return {};
  const diff: Partial<FluxSettings> = Object.fromEntries(
    fields.filter((field) => !same(current[field], base[field])).map((f) => [f, current[f]]),
  );
  // The box judges each threshold against the stored others, so they go together; the stop mark
  // only when the box sent one, since an older box refuses the key.
  const { contextHighTokens, contextRedTokens, contextDenyTokens } = current;
  const any =
    'contextHighTokens' in diff || 'contextRedTokens' in diff || 'contextDenyTokens' in diff;
  if (!any || contextHighTokens === undefined || contextRedTokens === undefined) return diff;
  return {
    ...diff,
    contextHighTokens,
    contextRedTokens,
    ...(contextDenyTokens === undefined ? {} : { contextDenyTokens }),
  };
});
const dirty = computed(() => Object.keys(changed.value).length > 0);
const blocked = computed(
  () =>
    (thresholds.value && thresholdProblem.value !== null) ||
    (quiet.value && quietProblem.value !== null),
);

// Only harnesses the box found (`hello.agents`); the box refuses the others.
const harnesses = computed((): HarnessKind[] => props.store.state.agents);
const harnessLabel = (kind: HarnessKind): string =>
  kind === 'claude' ? 'Claude Code' : kind === 'pi' ? 'Pi' : 'opencode';
// From a box with quiet pushes the ask toggle gates every push an agent chooses to send, and the
// box's own notices (ADR 0061 § 1.5), and idle and done are progress pushes, off by default; an
// older box keeps the old meanings, so the old words. Each label says "an agent" with the new
// meanings, as any session may be the one pushing.
const askText = computed(() =>
  quiet.value ? 'an agent decides it needs me' : 'the agent asks a question',
);
const progress = computed(
  () =>
    [
      { field: 'notifyOnIdle', text: quiet.value ? 'an agent goes idle' : 'the agent goes idle' },
      {
        field: 'notifyOnDone',
        text: quiet.value ? 'an agent reports done' : 'the agent reports done or blocked',
      },
    ] as const,
);

const save = async (): Promise<void> => {
  if (form.value === null || blocked.value) return;
  busy.value = true;
  await props.store.saveSettings({ flux: changed.value });
  busy.value = false;
};
</script>

<template>
  <form class="flux" @submit.prevent="save">
    <h2>Flux</h2>
    <p v-if="form === null" class="hint">Loading…</p>
    <template v-else>
      <div v-show="show('flux-repos')" data-setting="flux-repos" class="field">
        <label for="flux-repos">Repositories directory</label>
        <input
          id="flux-repos"
          v-model="form.reposDir"
          type="text"
          autocomplete="off"
          :disabled="busy"
        />
      </div>
      <div v-show="show('flux-harness')" data-setting="flux-harness" class="field">
        <label for="flux-harness">Default harness</label>
        <select id="flux-harness" v-model="form.defaultHarness" :disabled="busy">
          <option v-for="h in harnesses" :key="h" :value="h">{{ harnessLabel(h) }}</option>
        </select>
      </div>
      <fieldset v-show="show('flux-notify')" data-setting="flux-notify" class="notify">
        <legend>Notify me when</legend>
        <label class="trigger">
          <input
            v-model="form.notifyOnAsk"
            type="checkbox"
            :aria-describedby="quiet ? 'flux-ask-hint' : undefined"
            :disabled="busy"
          />
          <span>{{ askText }}</span>
        </label>
        <p v-if="quiet" id="flux-ask-hint" class="hint ask-hint">
          Off also stops the box's own notices, such as a restart, a storm or an escalation. Urgent
          pushes still ring.
        </p>
        <component :is="quiet ? 'fieldset' : 'div'" class="progress">
          <legend v-if="quiet">Progress pushes (off by default)</legend>
          <label v-for="t in progress" :key="t.field" class="trigger">
            <input v-model="form[t.field]" type="checkbox" :disabled="busy" />
            <span>{{ t.text }}</span>
          </label>
        </component>
      </fieldset>
      <div v-if="quiet" v-show="show('flux-mute')" data-setting="flux-mute">
        <MuteControl :store="store" />
      </div>
      <div v-if="quiet" v-show="show('flux-quiet')" data-setting="flux-quiet">
        <QuietPushes
          :quiet-hours="form.quietHours ?? null"
          :disabled="busy"
          @update:quiet-hours="form.quietHours = $event"
          @problem="quietProblem = $event"
        />
      </div>
      <div v-if="thresholds" v-show="show('flux-context')" data-setting="flux-context">
        <ContextThresholds
          :high="form.contextHighTokens"
          :red="form.contextRedTokens"
          :deny="form.contextDenyTokens"
          :disabled="busy"
          @update:high="form.contextHighTokens = $event"
          @update:red="form.contextRedTokens = $event"
          @update:deny="form.contextDenyTokens = $event"
          @problem="thresholdProblem = $event"
        />
      </div>
      <label
        v-if="routing"
        v-show="show('flux-routing')"
        data-setting="flux-routing"
        class="field trigger"
      >
        <input v-model="form.routing" type="checkbox" class="routing" :disabled="busy" />
        <span>Route tree sessions to their managers instead of telling you</span>
      </label>
      <div v-if="askTool" v-show="show('flux-ask-tool')" data-setting="flux-ask-tool" class="field">
        <label class="trigger">
          <input
            v-model="form.askTool"
            type="checkbox"
            class="ask-tool"
            aria-describedby="flux-ask-tool-hint"
            :disabled="busy"
          />
          <span>Ask tool (flux_ask)</span>
        </label>
        <p id="flux-ask-tool-hint" class="hint ask-tool-hint">
          On: agents ask material questions with flux_ask. Off: they raise decisions in their reply
          and mark the turn blocked. Applies to sessions started or restarted after the change.
        </p>
      </div>
      <button v-show="formShown" type="submit" :disabled="!dirty || busy || blocked">
        <Icon name="save" /> {{ dirty ? 'Save changes' : 'Saved' }}
      </button>
    </template>
    <dl v-show="show('flux-versions')" data-setting="flux-versions" class="versions">
      <template v-for="row in versions" :key="row.name">
        <dt>{{ row.name }}</dt>
        <dd>{{ row.value }}</dd>
      </template>
    </dl>
    <div v-if="showUpdate" v-show="show('flux-update')" data-setting="flux-update" class="update">
      <template v-if="inProgress">
        <p v-if="update.failed !== null" class="update-error">Update failed: {{ update.failed }}</p>
        <p v-else class="hint">Updating to {{ update.target }}… {{ phaseLabel }}</p>
        <button v-if="draining" type="button" class="secondary update-now" @click="updateNow">
          Update now
        </button>
        <button v-if="update.failed !== null" type="button" class="secondary" @click="retryUpdate">
          <Icon name="retry" /> Retry
        </button>
      </template>
      <template v-else-if="checkView !== null">
        <p v-if="checkView.kind === 'unavailable'" class="hint update-unavailable">
          Couldn't check for updates.
        </p>
        <p v-else-if="checkView.kind === 'up-to-date'" class="hint update-current">
          {{ checkView.label }}
        </p>
        <template v-else>
          <p class="update-status">
            {{ checkView.label }}
            <Icon v-if="checkView.verified" name="verified" />
          </p>
          <button
            type="button"
            class="update-btn"
            :disabled="!checkView.verified"
            @click="startUpdate"
          >
            Update to {{ checkView.version }}
          </button>
        </template>
      </template>
    </div>
    <div v-if="env.length > 0" v-show="show('flux-env')" data-setting="flux-env">
      <dl class="env">
        <template v-for="row in env" :key="row.name">
          <dt>{{ row.name }}</dt>
          <dd>{{ row.value }}</dd>
        </template>
      </dl>
      <p class="hint">Set in the daemon's environment; change them there.</p>
    </div>
  </form>
</template>

<style scoped>
.flux {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

h2 {
  font-size: 1rem;
  margin: 0 0 0.25rem;
}

.hint {
  color: var(--muted);
  margin: 0.5rem 0 0;
}

.notify {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin: 0.25rem 0;
}

.progress {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.progress legend {
  color: var(--muted);
  font-size: 0.85rem;
  padding: 0;
}

.trigger {
  display: flex;
  gap: 0.4rem;
  align-items: center;
}

.ask-hint {
  margin: 0 0 0 1.4rem;
  font-size: 0.85rem;
}

.ask-tool-hint {
  margin: 0;
  font-size: 0.85rem;
}

.env,
.versions {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.25rem 0.75rem;
  margin: 0.75rem 0 0;
  font-size: 0.85rem;
}

dt {
  color: var(--muted);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-family: var(--font-code);
}

.update {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  margin: 0.75rem 0 0;
}

.update-error {
  color: var(--danger);
  margin: 0;
}

.update-status {
  margin: 0;
}
</style>
