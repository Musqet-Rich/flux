<script setup lang="ts">
import type { FluxEvent } from '@flux/protocol';
import { computed, ref } from 'vue';

import { chatLinks } from './chat-links.ts';
import { describeEvent } from './describe-event.ts';
import EventCard from './EventCard.vue';
import type { FetchFile, HeldState } from './event-view.ts';
import FileOffer from './FileOffer.vue';
import Icon from './Icon.vue';
import MessageBody from './MessageBody.vue';
import MessageMenu from './MessageMenu.vue';

// One entry of the session timeline. Every event type renders as one of eleven shapes
// (describe-event.ts, event-view.ts) so the template stays a switch on `kind`; the detail (tool
// input/output) opens on tap, a `link` opens in a new tab, a `warning` keeps its text (hook
// stderr) behind a disclosure, a `divider` rules across the timeline where the agent's context
// was cleared, a `task` is a note that opens that subagent's chat, and a `report` keeps the
// subagent's final report (what the parent actually read) behind a disclosure, rendered as
// Markdown like any reply. A message bubble carries a menu (MessageMenu) and, when it answers an
// earlier message, that message's first line as a chip (`quote`, looked up by the parent) that
// scrolls to it; a message a manager sent names it above the text. A signal row (a task, a PR, a failed hook, a compaction) opens with its icon. A
// `card` is a report or an open (EventCard, ADR 0063). A push, or a notify that asked to ring
// the phone, ends with a quiet mark: pushed, held, or not pushed (ADR 0061, ADR 0063 § 3). A
// `offered` row is a file the agent offered (ADR 0036), drawn as a download card (FileOffer) when
// the parent passes the fetch it needs, and as a plain note of its name otherwise. The card is
// keyed by the file: rows are keyed by `seq`, which is per session, so without it a card switched
// to another session's row at the same `seq` would keep the first file's bytes. A message the box
// is holding while the session saves its notes and compacts says so under its text, faded, until
// it goes; one the box dropped says it was not sent, and the row after it says why. Each bubble
// ends with the time the box logged it (MessageBody, which draws the bubble's inside).

const props = withDefaults(
  defineProps<{
    event: FluxEvent;
    quote?: string | null;
    // A held message (ADR 0042 § 20): `held` until the box delivers it, `dropped` if it never will.
    held?: HeldState | null;
    // The box's own message to the agent (ADR 0042 § 4): a note, not the operator's bubble.
    self?: boolean;
    thumbs?: Record<string, string>;
    fetchFile?: FetchFile | null;
  }>(),
  { quote: null, held: null, self: false, thumbs: () => ({}), fetchFile: null },
);
defineEmits<{ task: [toolUseId: string]; reply: [seq: number]; jump: [seq: number] }>();

const { RichText, SessionLink } = chatLinks;
const expanded = ref(false);

// A tool output or a raw agent line can run to hundreds of KB; the detail is only stringified
// once opened and never past this many characters, so a long event cannot stall the timeline.
const detailCap = 64 * 1024;

const json = (value: unknown): string => {
  const text = JSON.stringify(value, null, 2);
  return text.length > detailCap ? `${text.slice(0, detailCap)}\n… truncated at 64 KiB` : text;
};

const view = computed(() => describeEvent(props.event, props.self));
const hasDetail = computed(() => view.value.detail !== undefined);
const detail = computed(() => (expanded.value && hasDetail.value ? json(view.value.detail) : null));
const toggle = (): void => {
  expanded.value = !expanded.value;
};
const isMessage = computed(() => view.value.kind === 'user' || view.value.kind === 'assistant');
const offered = computed(() => (view.value.kind === 'offered' ? (view.value.file ?? null) : null));
const offeredThumb = computed(() =>
  offered.value === null ? null : (props.thumbs[offered.value.id] ?? null),
);
const offeredName = computed(() => `File offered: ${offered.value?.name ?? ''}`);
// The chip shows the quoted message's first non-blank line only; a source not in the log
// (an older device's partial sync) still gets a chip that says what the row is.
const quoteLine = computed(
  () => props.quote?.split('\n').find((line) => line.trim() !== '') ?? 'earlier message',
);
</script>

<template>
  <article class="item" :class="[view.kind, view.tone, held]" :data-seq="event.seq">
    <MessageMenu
      v-if="isMessage"
      :text="view.text"
      :side="view.kind === 'user' ? 'left' : 'right'"
      @reply="$emit('reply', event.seq)"
    />
    <button
      v-if="view.replyTo !== undefined"
      type="button"
      class="quote"
      @click="$emit('jump', view.replyTo)"
    >
      <Icon name="reply" /> {{ quoteLine }}
    </button>
    <span v-if="view.sender !== undefined" class="sender">
      From manager <SessionLink :session="view.sender" />
    </span>
    <MessageBody
      v-if="isMessage"
      :text="view.text"
      :ts="event.ts"
      :attachments="view.attachments"
      :thumbs="thumbs"
      :held="held"
    />
    <FileOffer
      v-else-if="offered !== null && fetchFile !== null"
      :key="offered.id"
      :file="offered"
      :note="view.text"
      :thumb="offeredThumb"
      :fetch-file="fetchFile"
    />
    <span v-else-if="offered !== null" class="note">{{ offeredName }}</span>
    <EventCard v-else-if="view.kind === 'card' && view.card !== undefined" :card="view.card" />
    <template v-else-if="view.kind === 'tool'">
      <button type="button" class="summary" :disabled="!hasDetail" @click="toggle">
        {{ view.text }}
      </button>
      <pre v-if="detail !== null" class="detail">{{ detail }}</pre>
    </template>
    <a
      v-else-if="view.kind === 'link'"
      class="note link"
      :href="view.href"
      target="_blank"
      rel="noopener noreferrer"
      ><Icon v-if="view.icon !== undefined" :name="view.icon" /> {{ view.text }}</a
    >
    <details v-else-if="view.kind === 'warning' && hasDetail" class="disclosure">
      <summary class="note">
        <Icon v-if="view.icon !== undefined" :name="view.icon" /> {{ view.text }}
      </summary>
      <pre class="detail stderr">{{ view.detail }}</pre>
    </details>
    <details v-else-if="view.kind === 'report' && hasDetail" class="disclosure">
      <summary class="note">
        <Icon v-if="view.icon !== undefined" :name="view.icon" /> {{ view.text }}
      </summary>
      <div class="detail report"><RichText :text="String(view.detail)" /></div>
    </details>
    <button
      v-else-if="view.kind === 'task'"
      type="button"
      class="note task"
      @click="$emit('task', view.task ?? '')"
    >
      <Icon v-if="view.icon !== undefined" :name="view.icon" /> {{ view.text }}
      <Icon name="forward" />
    </button>
    <span v-else-if="view.kind === 'divider'" class="rule" role="separator"
      ><Icon v-if="view.icon !== undefined" :name="view.icon" /> {{ view.text }}</span
    >
    <span v-else class="note"
      ><template v-if="view.icon !== undefined"><Icon :name="view.icon" /> </template>{{ view.text
      }}<span v-if="view.push !== undefined" class="pushed" :title="view.push.title"
        ><template v-if="view.push.state === 'pushed'"> · <Icon name="bell" /> pushed</template
        ><template v-else-if="view.push.state === 'held'"> · <Icon name="held" /> held</template
        ><template v-else> · not pushed</template></span
      ></span
    >
  </article>
</template>

<style scoped>
.item {
  max-width: 100%;
  /* A flex child's min-width is its content by default, so one unbreakable token (a quoted
     grep pattern, a long path) would widen the whole timeline past the viewport. */
  min-width: 0;
  overflow-wrap: anywhere;
}

.user,
.assistant {
  position: relative;
  padding: 0.6rem 0.8rem;
  border-radius: var(--radius);
  max-width: 85%;
}

.user {
  padding-left: 2rem;
}

.assistant {
  padding-right: 2rem;
}

/* The menu's room is at the top right; the stamp below it reaches the bubble's normal inset so
   both sides' times sit at the same bottom-right corner (MessageBody.vue). */
.assistant :deep(.stamp) {
  margin-right: -1.2rem;
}

.quote {
  display: block;
  width: 100%;
  margin-bottom: 0.4rem;
  padding: 0.25rem 0.5rem;
  border-left: 2px solid currentColor;
  border-radius: 0;
  background: rgb(0 0 0 / 15%);
  color: inherit;
  opacity: 0.85;
  font-size: 0.8rem;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user {
  align-self: flex-end;
  background: var(--accent);
  color: var(--accent-fg);
}

.assistant {
  align-self: flex-start;
  background: var(--panel-2);
}

/* Not sent yet, or never: the bubble is faded and dashed, and a line under the text says which. */
.user.held,
.user.dropped {
  opacity: 0.7;
  outline: 1px dashed currentcolor;
  outline-offset: -3px;
}

/* A manager's message names its sender above the text (a broadcast's text says it is one). */
.sender {
  display: block;
  margin-bottom: 0.25rem;
  font-size: 0.75rem;
  opacity: 0.85;
}

/* A card spans the timeline, up to a readable width. */
.card {
  align-self: center;
  width: min(100%, 36rem);
}

/* A file the agent offered sits on the agent's side, as wide as a reply may be. */
.offered {
  align-self: flex-start;
  max-width: 85%;
}

/* Code panels and table headers in the user bubble sit on the accent colour, so the panel tint
   is a shade of it rather than the assistant's panel token. Code inside a fence keeps the
   global reset, or it would be tinted twice. */
.user :deep(.markdown code),
.user :deep(.markdown pre),
.user :deep(.markdown th) {
  background: rgb(0 0 0 / 15%);
}

.user :deep(.markdown pre code) {
  background: transparent;
}

/* The tick's green and the cross's red are unreadable on the accent, so a copied inline span
   (InlineCode.vue) keeps the bubble's text colour and shows a ring in it: solid for copied,
   dashed for failed. */
.user :deep(.markdown code.copied),
.user :deep(.markdown code.failed) {
  color: inherit;
  box-shadow: none;
  outline: 2px solid currentcolor;
}

.user :deep(.markdown code.failed) {
  outline-style: dashed;
}

.user :deep(.markdown pre),
.user :deep(.markdown th),
.user :deep(.markdown td) {
  border-color: rgb(0 0 0 / 25%);
}

.user :deep(.markdown a),
.user :deep(.markdown blockquote),
.user :deep(a.session-link) {
  color: inherit;
}

.tool {
  align-self: stretch;
}

.summary {
  background: transparent;
  color: var(--muted);
  padding: 0.15rem 0;
  text-align: left;
  font-family: var(--font-code);
  font-size: 0.8rem;
  width: 100%;
}

.summary:disabled {
  opacity: 1;
}

.ok .summary {
  color: var(--ok);
}

.error .summary,
.error .note {
  color: var(--danger);
}

.warn .note {
  color: var(--warn);
}

/* Positioned, so the `.visually-hidden` labels of a report's Markdown (base.css, absolute) scroll
   and clip in here rather than lengthening the chat below its last row. */
.detail {
  position: relative;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.5rem;
  max-height: 16rem;
  overflow: auto;
}

.note {
  align-self: center;
  color: var(--muted);
  font-size: 0.8rem;
}

/* The push mark stays quiet whatever the row's tone. */
.pushed {
  color: var(--muted);
  white-space: nowrap;
}

.ok .link {
  color: var(--ok);
}

.divider {
  align-self: stretch;
}

.rule {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: var(--muted);
  font-size: 0.8rem;
}

.rule::before,
.rule::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--border);
}

.warn .rule {
  color: var(--warn);
}

.disclosure {
  align-self: stretch;
  text-align: center;
}

.disclosure summary {
  cursor: pointer;
}

.stderr {
  text-align: left;
  font-size: 0.8rem;
  white-space: pre-wrap;
}

.report {
  text-align: left;
  font-size: 0.9rem;
}

.task {
  background: transparent;
  padding: 0.15rem 0.4rem;
  color: var(--accent);
}
</style>
