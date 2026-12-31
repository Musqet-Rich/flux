// The Ed25519 public keys that a release may be signed with (ADR 0069). V2 and V3 share them, and the
// signed words (`signed-bytes.ts`) keep their releases apart. One is live, two are spares, and any
// one of them will do. No variable, setting or file adds a key: a build with others is another build.
export const trustedKeys: readonly string[] = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAgxsI5pG1dFpWMil0SsyHLOsVJVXEXquUcKm8gA4rKGc=
-----END PUBLIC KEY-----
`,
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWFsNn/5hDuiHpZREmICSZMtS2cHj019/ObP6KLwxGXg=
-----END PUBLIC KEY-----
`,
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWKiT069wl6UVOQNMrKNT2bhY3SgsQZTZ6hPsRl5WnLo=
-----END PUBLIC KEY-----
`,
];
