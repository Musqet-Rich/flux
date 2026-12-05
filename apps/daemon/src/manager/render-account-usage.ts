import { guards } from '@flux/protocol';

import { formatRenewal } from './format-renewal.ts';

// The tail `flux_sessions_list` gives a session's line for its Claude account and that account's
// usage: `  acct someone@example.com (Org) 5h 42% (resets 2h10m) weekly 12% (resets 3d)`. Only the
// 5-hour and weekly windows are shown, and only while their reading is current: one past its reset
// says nothing about the new window. Nothing at all for a session with neither (pi, opencode, or
// a Claude session that has not spawned since this shipped). Read from the control socket's reply,
// so every field is checked here, not trusted.

const { isRecord, isString, isNumber, isArrayOf } = guards;

interface Window {
  name: string;
  utilisation: number;
  resetsAt: string;
}

const isWindow = (v: unknown): v is Window =>
  isRecord(v) && isString(v['name']) && isNumber(v['utilisation']) && isString(v['resetsAt']);

const labels: [name: string, label: string][] = [
  ['five_hour', '5h'],
  ['seven_day', 'weekly'],
];

const accountLabel = (account: unknown): string | null => {
  if (!isRecord(account)) return null;
  if (account['kind'] === 'api_key') return 'API key';
  const email = account['email'];
  if (!isString(email)) return null;
  const org = account['org'];
  return isString(org) ? `${email} (${org})` : email;
};

const windowParts = (usage: unknown, now: number): string[] => {
  const windows = isArrayOf(usage, isWindow) ? usage : [];
  return labels.flatMap(([name, label]) => {
    const w = windows.find((candidate) => candidate.name === name);
    if (w === undefined || !(Date.parse(w.resetsAt) > now)) return [];
    const percent = `${String(Math.round(w.utilisation * 100))}%`;
    return [`${label} ${percent} (resets ${formatRenewal(w.resetsAt, now)})`];
  });
};

export const renderAccountUsage = (
  s: { account?: unknown; usage?: unknown },
  now: number,
): string => {
  const label = accountLabel(s.account);
  const parts = [...(label === null ? [] : [label]), ...windowParts(s.usage, now)];
  if (parts.length === 0) return '';
  return `  ${label === null ? 'usage' : 'acct'} ${parts.join(' ')}`;
};
