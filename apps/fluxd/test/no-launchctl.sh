#!/bin/sh
# In place of the real launchctl in every fluxd that a test makes or starts (`no-launchctl.ts`).
echo "there is no launchctl in a test. It was asked to: $*" >&2
exit 64
