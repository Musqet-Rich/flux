// The jobs of ci.yml that must have run and passed on the commit of a release. Whatever else ran
// there must not have failed either.
export const requiredChecks = [
  'check (pinned deps, fmt, lint, typecheck, test)',
  'e2e (Playwright flow against the built relay, daemon and PWA)',
  // All there is of an update under launchd.
  'service (launchd on macOS)',
  'service (systemd on Linux)',
  'whole path (Chrome, app, relay, fluxd, scripted agent)',
] as const;
