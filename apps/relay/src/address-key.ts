import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

import { isNearby } from './is-nearby.ts';

// What the limits per address count under. An IPv6 address counts as its /64 block, since one
// machine usually has all of it (2-messages-versions, 2.2). It is kept in memory only.

// The eight groups of an IPv6 address. The URL parser gives every spelling of one address the
// same text, with at most one `::`.
const groupsOf = (address: string): string[] => {
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = '', tail] = canonical.split('::');
  const before = head === '' ? [] : head.split(':');
  if (tail === undefined) return before;
  const after = tail === '' ? [] : tail.split(':');
  const zeros = Array.from({ length: 8 - before.length - after.length }, () => '0');
  return [...before, ...zeros, ...after];
};

const blockOf = (address: string): string => {
  // A link-local address may carry the name of an interface after a `%`.
  const [bare = ''] = address.split('%');
  if (isIP(bare) !== 6) return bare;
  const groups = groupsOf(bare);
  // An IPv4 address written as IPv6, `::ffff:192.0.2.1`. All of those are in one /64.
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .map((group) => Number.parseInt(group, 16))
      .flatMap((pair) => [Math.floor(pair / 256), pair % 256])
      .join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
};

// Behind a reverse proxy every connection comes from the proxy, so the setting says whether to
// believe its X-Forwarded-For. The proxy adds the address it saw at the end; whatever stands
// before that came from the client. Without the setting the header is never read, or a client
// could choose what it is counted under. An entry that is no address, such as one with a port,
// is not believed either: each port would count as somebody new.
//
// Nor is anybody believed who comes from the internet. The proxy is on this machine or in a private
// network, so that is somebody who has got past it, and who could count as another one each time.
export const addressKey = (request: IncomingMessage, trustProxy: boolean): string => {
  const own = request.socket.remoteAddress ?? '';
  if (!trustProxy || !isNearby(own)) return blockOf(own);
  const last = String(request.headers['x-forwarded-for'] ?? '')
    .split(',')
    .at(-1)
    ?.trim();
  return blockOf(last !== undefined && isIP(last) !== 0 ? last : own);
};
