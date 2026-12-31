import { BlockList, isIP } from 'node:net';

// The networks that nobody on the internet has an address in: this machine, private ones, those
// behind the shared addresses of a provider or a VPN, and one cable or radio.
const nearby = new BlockList();
for (const [network, bits] of [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10],
  ['169.254.0.0', 16],
] as const) {
  nearby.addSubnet(network, bits, 'ipv4');
}
nearby.addAddress('::1', 'ipv6');
nearby.addSubnet('fc00::', 7, 'ipv6');
nearby.addSubnet('fe80::', 10, 'ipv6');

// Whether a connection from this address is from such a network. An IPv4 address may be written as
// IPv6, and a link-local one may carry the name of an interface after a `%`.
export const isNearby = (address: string): boolean => {
  const [bare = ''] = address.split('%');
  const family = isIP(bare);
  return family !== 0 && nearby.check(bare, family === 6 ? 'ipv6' : 'ipv4');
};
