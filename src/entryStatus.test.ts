import { describe, expect, it } from 'vitest';
import { ENTRY_STATUSES, normalizeEntryStatus } from './entryStatus';

describe('normalizeEntryStatus', () => {
  it('reads stable, empty and unknown values as active', () => {
    expect(normalizeEntryStatus('stable')).toBe('active');
    expect(normalizeEntryStatus('')).toBe('active');
    expect(normalizeEntryStatus(undefined)).toBe('active');
    expect(normalizeEntryStatus('beta')).toBe('active');
  });

  it('keeps every status the CLI accepts', () => {
    for (const s of ENTRY_STATUSES) expect(normalizeEntryStatus(s)).toBe(s);
    expect(normalizeEntryStatus(' Experimental ')).toBe('experimental');
  });
});
