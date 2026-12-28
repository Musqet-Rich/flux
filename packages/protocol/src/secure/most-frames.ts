// How many frames one key may seal. Far below what AES-GCM allows, and more than a connection ever
// needs.
export const mostFrames: bigint = 2n ** 32n;
