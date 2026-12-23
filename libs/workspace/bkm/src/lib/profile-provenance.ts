import type { BusinessProfile, ProfileProvenanceState } from '@kodem/contracts';

/* Where each detail of the profile came from, and whether the owner approved it. */

const PROVENANCE_KEY = 'fieldProvenance';

export function readProvenance(profile: BusinessProfile): ProfileProvenanceState {
  const raw = profile.sourceData?.[PROVENANCE_KEY];
  if (!raw || typeof raw !== 'object') {
    return { fields: {} };
  }
  const record = raw as ProfileProvenanceState;
  return {
    fields: record.fields ?? {},
    lastSyncAt: record.lastSyncAt,
    lastSyncStatus: record.lastSyncStatus,
    lastSyncMessage: record.lastSyncMessage,
    extras: record.extras,
  };
}

export function writeProvenance(
  profile: BusinessProfile,
  state: ProfileProvenanceState,
): BusinessProfile {
  return {
    ...profile,
    sourceData: {
      ...(profile.sourceData ?? {}),
      [PROVENANCE_KEY]: state,
    },
  };
}
