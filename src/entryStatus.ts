// The statuses `stack repo update-entry --status` accepts. Older catalogs (and the
// Browse vocabulary) say `stable` for the default; the editor treats it as `active`.
export const ENTRY_STATUSES = ['active', 'experimental', 'deprecated'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

/** Map any catalog status onto one the editor's <select> can show. Unknown or missing values read as `active`. */
export function normalizeEntryStatus(status: string | null | undefined): EntryStatus {
  const s = (status ?? '').trim().toLowerCase();
  return (ENTRY_STATUSES as readonly string[]).includes(s) ? (s as EntryStatus) : 'active';
}
