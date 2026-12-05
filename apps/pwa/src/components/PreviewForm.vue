<script setup lang="ts">
import { previewUrl } from '@flux/protocol';
import { computed, onMounted, ref } from 'vue';

// The Preview tab's URL field (ADR 0044), with what works said above it: Flux never reaches the
// box's localhost, so the address is the operator's own tunnel, Tailscale Serve the usual one.
// Shown when no URL is set, and behind the bar's Edit, where it can also clear the URL. Save takes
// only what the box would (`previewUrl.is`, an http or https address), trimmed. Opened by Edit,
// the field takes the focus, since the button that opened it is gone.

const props = defineProps<{ url: string | null; busy: boolean }>();
const emit = defineEmits<{ save: [url: string]; clear: []; cancel: [] }>();

const guide = 'https://github.com/Musqet-Rich/flux#preview';

const draft = ref(props.url ?? '');
const input = ref<HTMLInputElement | null>(null);
// One form on screen at a time, so a fixed id is unique.
const hintId = 'preview-url-hint';
const trimmed = computed(() => draft.value.trim());
const valid = computed(() => previewUrl.is(trimmed.value));
const invalid = computed(() => trimmed.value !== '' && !valid.value);

onMounted(() => {
  if (props.url !== null) input.value?.focus();
});

const save = (): void => {
  if (valid.value) emit('save', trimmed.value);
};
</script>

<template>
  <form class="form" @submit.prevent="save">
    <p>
      Show a dev server running for this session. Flux does not reach the box's localhost: paste an
      https address from your own tunnel, such as Tailscale Serve (<code
        >tailscale serve --bg --https=5173 http://localhost:5173</code
      >, then <code>https://box.tailnet.ts.net:5173</code>).
    </p>
    <p>
      A dev server that checks the Host header (Vite's <code>server.allowedHosts</code>) must list
      the <code>.ts.net</code> host. Some apps refuse to be framed; Open in new tab still works.
      <a :href="guide" target="_blank" rel="noopener noreferrer">Setting up a preview</a>
    </p>
    <label class="field">
      <span>Preview URL</span>
      <input
        ref="input"
        v-model="draft"
        type="url"
        inputmode="url"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        enterkeyhint="done"
        placeholder="https://box.tailnet.ts.net:5173"
        :maxlength="previewUrl.maxLength"
        :aria-invalid="invalid ? 'true' : undefined"
        :aria-describedby="invalid ? hintId : undefined"
      />
    </label>
    <p v-if="invalid" :id="hintId" class="hint">An http or https address, such as the one above.</p>
    <div class="actions">
      <button
        v-if="url !== null"
        type="button"
        class="secondary clear"
        :disabled="busy"
        @click="emit('clear')"
      >
        Clear
      </button>
      <button
        v-if="url !== null"
        type="button"
        class="secondary cancel"
        :disabled="busy"
        @click="emit('cancel')"
      >
        Cancel
      </button>
      <button type="submit" :disabled="busy || !valid">Save</button>
    </div>
  </form>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  padding: 1rem 0.75rem;
  max-width: 40rem;
  overflow-y: auto;
}

.form p {
  margin: 0;
  color: var(--muted);
}

.form code {
  font-family: var(--font-code);
  font-size: 0.9em;
  overflow-wrap: anywhere;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  color: var(--muted);
}

.form .hint {
  color: var(--warn);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

.clear {
  margin-right: auto;
}
</style>
