// A report key in key position (ADR 0042 § 6): `status:`, `needs:` or `next:` at the start of the
// summary or right after a `/` or a line break. The source only, so each reader picks its flags:
// parse-report.ts walks every key, routing-counts.ts asks whether there is one.
export const reportKey = String.raw`(^|\n|\/)\s*(status|needs|next)\s*:`;
