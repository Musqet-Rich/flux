<script setup lang="ts">
import type { RateWindow, SessionAccount } from '@flux/protocol';
import { computed, onMounted, onUnmounted, ref } from 'vue';

import type { ConnectionStatus } from '../client/create-connection.ts';
import type { PushState, SessionContext } from '../store/store-state.ts';
import { formatRenewal } from './format-renewal.ts';
import Icon from './Icon.vue';

// Connection state, the open session's context-window usage, the Claude account it runs on, its
// rate-limit windows and their renewal times, the way to turn notifications on and the last error
// with a close button to dismiss it, always visible at the bottom.

const props = withDefaults(
  defineProps<{
    status: ConnectionStatus;
    daemon: string | null;
    error: string | null;
    push: PushState;
    rateWindows: RateWindow[];
    // The open session's context window, or null off a session or before the first model call.
    context?: SessionContext | null;
    // The box's level for that size (`SessionSummary.contextLevel`, ADR 0042 § 20); null from a
    // daemon before it, when the share of the window colours the reading instead.
    level?: string | null;
    // The open session's Claude account (`SessionSummary.account`), or null off a session, for
    // pi and opencode, and from a daemon before it.
    account?: SessionAccount | null;
  }>(),
  { context: null, level: null, account: null },
);
defineEmits<{ enablePush: []; dismiss: [] }>();

const labels: Record<ConnectionStatus, string> = {
  stopped: 'Offline',
  connecting: 'Connecting…',
  no_host: 'Box offline',
  connected: 'Connected',
};

const label = computed(() =>
  props.status === 'connected' && props.daemon !== null
    ? `Connected to ${props.daemon}`
    : labels[props.status],
);

// A running clock, ticked once a minute, so a window's renewal counts down without a reload.
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => {
  if (timer !== null) clearInterval(timer);
});

// `ctx 239k` always, plus `· 24%` when the box knew the model's window. The colour is the box's
// level when it sends one: amber above its high threshold, red above its red one, as on the
// tab. From a daemon before levels, the percentage warns in amber from 70% and red from 90% (the
// tokens the tools already use, base.css).
const boxColours: Record<string, string> = { high: 'amber', red: 'red' };
const ctxLevel = (pct: number): string => {
  if (pct >= 90) return 'red';
  if (pct >= 70) return 'amber';
  return '';
};

const ctx = computed(() => {
  const c = props.context;
  if (c === null) return null;
  const tokens = c.tokens >= 1000 ? `${Math.round(c.tokens / 1000)}k` : String(c.tokens);
  const boxLevel = props.level === null ? null : (boxColours[props.level] ?? '');
  if (c.window === null || c.window <= 0) return { text: `ctx ${tokens}`, level: boxLevel ?? '' };
  const pct = Math.round((c.tokens / c.window) * 100);
  return { text: `ctx ${tokens} · ${pct}%`, level: boxLevel ?? ctxLevel(pct) };
});

// The account by its email, the organisation beside it where the bar has room (the style block
// drops it on a phone) and both on the title; an API key names no account. With several logins on
// one box this is what says which one a session's limits belong to.
const account = computed(() => {
  const a = props.account;
  if (a?.kind === 'api_key') return { email: 'API key', org: '', title: 'Claude: an API key' };
  if (a?.email === undefined) return null;
  const org = a.org ?? '';
  const title = `Claude account ${a.email}${org === '' ? '' : ` (${org})`}`;
  return { email: a.email, org, title };
});

// The agent names its windows on the wire (`five_hour`, `seven_day`, ...). The two known ones
// get a short label; any other only earns a place on a phone-width bar when it is the most used,
// which is the one the operator needs to know about.
const shortNames: Record<string, string> = { five_hour: '5h', seven_day: '7d' };

// A window past its reset is a reading of the window before: it is left out until the next one
// (an unparseable time is kept, without a renewal).
const current = computed(() =>
  props.rateWindows.filter((w) => !(Date.parse(w.resetsAt) <= now.value)),
);

const windows = computed(() => {
  const max = Math.max(...current.value.map((w) => w.utilisation));
  return current.value
    .filter((w) => Object.hasOwn(shortNames, w.name) || w.utilisation === max)
    .map((w) => ({
      name: w.name,
      label: shortNames[w.name] ?? w.name.replaceAll('_', ' '),
      percent: `${Math.round(w.utilisation * 100)}%`,
      high: w.utilisation >= 0.8,
      renew: formatRenewal(w.resetsAt, now.value),
      // The binding window is the most used one: its renewal is the one that matters, so it is
      // the last to go when the bar is narrow (the style block drops the others first).
      binding: w.utilisation === max,
      resetsAt: w.resetsAt,
    }));
});

// Tapping the group adds one line of absolute local times under the relative renewals.
const expanded = ref(false);
const toggle = (): void => {
  expanded.value = !expanded.value;
};

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const localTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : timeFormat.format(date);
};

const absolute = computed(() =>
  windows.value
    .map((w) => ({ label: w.label, time: localTime(w.resetsAt) }))
    .filter((w) => w.time !== ''),
);
</script>

<template>
  <footer class="bar">
    <span class="status" :class="status">{{ label }}</span>
    <span v-if="ctx !== null" class="ctx" :class="ctx.level">{{ ctx.text }}</span>
    <span v-if="account !== null" class="account" :title="account.title">
      <span class="email">{{ account.email }}</span>
      <span v-if="account.org !== ''" class="org">{{ account.org }}</span>
    </span>
    <span v-if="windows.length > 0" class="windows" @click="toggle">
      <span v-for="w in windows" :key="w.name" class="win-group">
        <span class="window" :class="{ high: w.high }">{{ w.label }} {{ w.percent }}</span>
        <span v-if="w.renew !== ''" class="renew" :class="{ binding: w.binding }">
          <Icon name="renew" /> {{ w.renew }}</span
        >
      </span>
    </span>
    <span v-if="expanded && absolute.length > 0" class="absolute">
      <span v-for="w in absolute" :key="w.label" class="at">{{ w.label }} {{ w.time }}</span>
    </span>
    <button v-if="push === 'off'" type="button" class="secondary push" @click="$emit('enablePush')">
      <Icon name="bell" /> Enable notifications
    </button>
    <span v-if="error !== null" class="error">
      <span role="alert">{{ error }}</span>
      <button
        type="button"
        class="icon-only dismiss"
        aria-label="Dismiss error"
        title="Dismiss"
        @click="$emit('dismiss')"
      >
        <Icon name="close" />
      </button>
    </span>
  </footer>
</template>

<style scoped>
.bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
  padding: 0.35rem 0.75rem;
  padding-bottom: calc(0.35rem + env(safe-area-inset-bottom));
  border-top: 1px solid var(--border);
  background: var(--panel);
  color: var(--muted);
  font-size: 0.8rem;
  /* A long daemon name or an error carrying a path breaks rather than widening the page. */
  overflow-wrap: anywhere;
}

.status.connected {
  color: var(--ok);
}

.status.no_host,
.status.stopped {
  color: var(--warn);
}

.ctx {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ctx.amber {
  color: var(--warn);
}

.ctx.red {
  color: var(--danger);
}

/* The account, its email cut short rather than wrapped: the windows beside it matter more. */
.account {
  display: inline-flex;
  gap: 0.35rem;
  min-width: 0;
  max-width: 20rem;
  white-space: nowrap;
}

.email {
  overflow: hidden;
  text-overflow: ellipsis;
}

.org::before {
  content: '· ';
}

@media (max-width: 480px) {
  .account {
    max-width: 10rem;
  }

  .org {
    display: none;
  }
}

/* One run, `5h 13% ↻ 2h10m · 7d 24% ↻ 11h` (the arrow an Icon), tapped for a line of absolute times. Each window
   is one unbreakable piece; the run wraps between windows when the bar cannot hold them all. */
.windows {
  cursor: pointer;
}

.win-group {
  white-space: nowrap;
}

/* On a phone-width bar the whole run would wrap under the connection and context readings, so
   the renewals of the non-binding windows go first and only the most used window keeps its
   renewal arrow. A breakpoint rather than a measurement: the bar's other occupants are fixed-size and
   the phone is where the space runs out. */
@media (max-width: 480px) {
  .renew:not(.binding) {
    display: none;
  }
}

/* The dot trails a window rather than leading the next, so a wrapped line never opens with it. */
.win-group:not(:last-child)::after {
  content: ' · ';
}

.window.high {
  color: var(--warn);
}

.renew {
  color: var(--muted);
}

.at {
  white-space: nowrap;
}

.at:not(:last-child)::after {
  content: ' · ';
}

.push {
  padding: 0.2rem 0.6rem;
  font-size: 0.8rem;
}

.error {
  color: var(--danger);
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
}

.dismiss {
  background: transparent;
  color: inherit;
  font-size: 0.9rem;
  padding: 0.1rem 0.25rem;
}
</style>
