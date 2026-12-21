<script setup lang="ts">
import type { Attachment } from '@flux/protocol';
import type { VNode } from 'vue';
import { computed } from 'vue';

import { useToday } from '../composables/useToday.ts';
import { sharedLinks } from '../markdown/shared-links.ts';
import type { HeldState } from '../store/held-writes.ts';
import Icon from './Icon.vue';
import MessageAttachments from './MessageAttachments.vue';
import { messageTime } from './message-time.ts';

// The inside of a message bubble (EventItem.vue), on either side: the text as Markdown, the
// files sent with it, the line saying the box is holding it or dropped it, and last the time
// the box logged it (`ts`, message-time.ts), small and muted at the bottom right with the full
// date and time on hover. The stamp is the event's time, so history shows when each message
// was sent, not when it was drawn; `useToday` moves the day on at midnight so a timeline left
// open overnight dates yesterday's messages.

const props = defineProps<{
  text: string;
  ts: string;
  attachments?: Attachment[] | undefined;
  thumbs: Record<string, string>;
  held: HeldState | null;
}>();

// Both sides write Markdown (the operator pastes agent output back and uses tables and code
// too). A functional component so the VNode tree is built inside its own render, not in the
// template. A path into the shared folder renders as a link to it (shared-links.ts).
const Markdown = (): VNode => sharedLinks.render(props.text);
const heldLine = computed(() =>
  props.held === 'held' ? 'Held while the session compacts' : 'Not delivered',
);
const today = useToday();
const stamp = computed(() => messageTime(props.ts, today.value));
</script>

<template>
  <Markdown />
  <MessageAttachments
    v-if="attachments !== undefined"
    :attachments="attachments"
    :thumbs="thumbs"
  />
  <span v-if="held !== null" class="held-line"
    ><Icon :name="held === 'held' ? 'held' : 'warning'" /> {{ heldLine }}</span
  >
  <time v-if="stamp !== null" class="stamp" :datetime="ts" :title="stamp.full">{{
    stamp.short
  }}</time>
</template>

<style scoped>
.held-line {
  display: block;
  margin-top: 0.3rem;
  font-size: 0.75rem;
}

/* The time sits on its own line at the bottom right in small type, so a short bubble grows by
   no more than the stamp's own width ("09:41", or "3 Dec 09:41" for an earlier day). */
.stamp {
  display: block;
  margin-top: 0.15rem;
  margin-bottom: -0.2rem;
  font-size: 0.7rem;
  line-height: 1.2;
  text-align: right;
  white-space: nowrap;
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}
</style>
