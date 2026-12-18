/** True for a nightly build (`+nightly.N` or `-nightly`), matching `is_nightly` in src-tauri/src/lib.rs. */
export function isNightly(version: string | null | undefined): boolean {
  if (!version) return false;
  return /[-+]nightly(?:[.+]|$)/.test(version);
}
