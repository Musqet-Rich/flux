import { guards } from './guards.ts';
import type { ProcessMethods } from './process-methods.ts';
import { processMethods } from './process-methods.ts';
import type { PwaSample } from './pwa-sample.ts';
import { pwaSample } from './pwa-sample.ts';
import type { SharedMethods } from './shared-methods.ts';
import { sharedMethods } from './shared-methods.ts';
import { skillName } from './skill-name.ts';
import type { SpendMethods } from './spend-methods.ts';
import { spendMethods } from './spend-methods.ts';

// The calls about the device and the box rather than a session (protocol.md § 7), merged into
// `RpcMethods`: pairing, the device's push subscription, the session it shows the operator, the
// paired devices, the box's skills, its shared folder (shared-methods.ts), the PWA's resource
// meter samples, the manual the Help page shows, the Spend page's calls (spend-methods.ts) and a
// session's processes (process-methods.ts).

// A paired device as the box lists it; `current` marks the caller's own device.
export interface Device {
  deviceId: string;
  name?: string;
  pairedAt: string;
  lastSeenAt?: string;
  current: boolean;
}

// A box-side skill (ADR 0015, § skills): `name` is the skill's directory under the flux user's
// `~/.claude/skills`, `body` the contents of that directory's `SKILL.md`. The daemon reads and
// writes only these files; it is not an execution surface. `name` is a safe single path segment
// (skill-name.ts), enforced on `skills.write`/`skills.delete`.
export interface Skill {
  name: string;
  body: string;
}

export interface BoxMethods extends SharedMethods, SpendMethods, ProcessMethods {
  'pair.request': { params: { devPub: string; proof: string }; result: { deviceId: string } };
  'push.subscribe': { params: { subscription: unknown }; result: Record<string, never> };
  // The session this connection shows the operator, or null (ADR 0049). `visible` (ADR 0060 § 5)
  // is no longer read (ADR 0061 § 4.2); it stays optional so an older device is not refused.
  'presence.set': {
    params: { session: string | null; visible?: boolean };
    result: Record<string, never>;
  };
  'devices.list': { params: Record<string, never>; result: Device[] };
  'devices.remove': { params: { deviceId: string }; result: Record<string, never> };
  // Box-side skills under the flux user's `~/.claude/skills` (§ skills). `list` reads every
  // `<name>/SKILL.md`; `write` creates or overwrites one, making the `<name>/` dir as needed;
  // `delete` removes the skill. `name` is a safe single path segment (skill-name.ts) — anything
  // that could escape the skills dir is `bad_params`. A daemon built before these shipped answers
  // `not_found`, which the device treats as "no skills" and degrades (no editor, no autocomplete).
  'skills.list': { params: Record<string, never>; result: { skills: Skill[] } };
  'skills.write': { params: { name: string; body: string }; result: Record<string, never> };
  'skills.delete': { params: { name: string }; result: Record<string, never> };
  // A reading of the PWA's resource meter (ADR 0063 § 15, pwa-sample.ts): the box writes it to
  // its process log, never to the event log, and takes no other action. A daemon before it
  // answers `not_found`, which the device ignores.
  'pwa.sample': { params: PwaSample; result: Record<string, never> };
  // The manual this daemon ships (ADR 0063 § 10), the Markdown it writes to `<data dir>/manual.md`,
  // for the PWA's Help page. A daemon before it answers `not_found`, and the page says so.
  'manual.read': { params: Record<string, never>; result: { markdown: string } };
}

const { isString, isRecord, isBoolean, isOptional } = guards;

const isEmpty = (v: unknown): v is Record<string, never> =>
  isRecord(v) && Object.keys(v).length === 0;

type Params = { [M in keyof BoxMethods]: (v: unknown) => v is BoxMethods[M]['params'] };

// Their params' guards, spread into rpc-methods.ts's `rpcMethods`.
const params: Params = {
  'pair.request': (v): v is BoxMethods['pair.request']['params'] =>
    isRecord(v) && isString(v['devPub']) && isString(v['proof']),
  'push.subscribe': (v): v is BoxMethods['push.subscribe']['params'] =>
    isRecord(v) && isRecord(v['subscription']),
  'presence.set': (v): v is BoxMethods['presence.set']['params'] =>
    isRecord(v) &&
    (v['session'] === null || isString(v['session'])) &&
    isOptional(v['visible'], isBoolean),
  'devices.list': isEmpty,
  'devices.remove': (v): v is BoxMethods['devices.remove']['params'] =>
    isRecord(v) && isString(v['deviceId']),
  'skills.list': isEmpty,
  'skills.write': (v): v is BoxMethods['skills.write']['params'] =>
    isRecord(v) && skillName.is(v['name']) && isString(v['body']),
  'skills.delete': (v): v is BoxMethods['skills.delete']['params'] =>
    isRecord(v) && skillName.is(v['name']),
  'pwa.sample': pwaSample.is,
  'manual.read': isEmpty,
  ...sharedMethods.params,
  ...spendMethods.params,
  ...processMethods.params,
};

type Results = {
  [M in keyof SharedMethods | keyof SpendMethods | keyof ProcessMethods]: (
    v: unknown,
  ) => v is BoxMethods[M]['result'];
};

// The results' guards of the calls defined in their own modules, spread into rpc-results.ts's.
const results: Results = {
  ...sharedMethods.results,
  ...spendMethods.results,
  ...processMethods.results,
};

export const boxMethods: { params: Params; results: Results } = { params, results };
