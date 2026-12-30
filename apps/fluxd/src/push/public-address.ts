import type { LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';

// The address of a push service comes from an app. So nothing is sent to what is not on the open
// internet: this machine, its network, or a service that a cloud keeps for its machines.

const notPublic = new BlockList();
const four: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  // Multicast, and what is above it.
  ['224.0.0.0', 3],
];
for (const [net, prefix] of four) notPublic.addSubnet(net, prefix, 'ipv4');
// Of IPv6 only 2000::/3 is given out for the open internet, and these parts of it are not, or stand
// for an IPv4 address.
const six: [string, number][] = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];
for (const [net, prefix] of six) notPublic.addSubnet(net, prefix, 'ipv6');
const givenOut = new BlockList();
givenOut.addSubnet('2000::', 3, 'ipv6');

const isPublic = (address: string): boolean => {
  const family = isIP(address);
  if (family === 4) return !notPublic.check(address, 'ipv4');
  return family === 6 && givenOut.check(address, 'ipv6') && !notPublic.check(address, 'ipv6');
};

// Whether a push service can be there, as far as the address itself says. What its name leads to is
// looked at when something is sent.
const isPossible = (endpoint: string): boolean => {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  if (protocol !== 'https:' || port !== '' || username !== '' || password !== '') return false;
  const bare = hostname.replaceAll(/^\[|\]$/gu, '');
  return isIP(bare) === 0 ? bare.includes('.') : isPublic(bare);
};

const among = (addresses: readonly LookupAddress[]): LookupAddress[] =>
  addresses.filter(({ address }) => isPublic(address));

export const publicAddress = { isPublic, isPossible, among };
