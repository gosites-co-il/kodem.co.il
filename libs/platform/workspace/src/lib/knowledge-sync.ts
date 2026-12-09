import {
  emptyBusinessKnowledge,
  parseBusinessKnowledge,
  type BusinessKnowledge,
  type KnowledgeSource,
} from '@kodem/contracts';
import { mergeKnowledge } from '@kodem/workspace/bkm';
import type { NormalizedProfileFact } from './profile-merge';

/**
 * Merge the knowledge draft from onboarding (discovery + AI, possibly edited
 * by the owner on the WOW screen) into what the profile already holds. The
 * draft comes back from the client, so it is parsed, never trusted as-is.
 * Owner-verified items already stored are never overwritten.
 */
export function applyKnowledgeDraft(
  stored: BusinessKnowledge | undefined,
  draft: unknown,
): BusinessKnowledge {
  return mergeKnowledge(stored ?? emptyBusinessKnowledge(), parseBusinessKnowledge(draft));
}

const OFFICIAL_SOURCE: Record<NormalizedProfileFact['source'], KnowledgeSource> = {
  GOOGLE_BUSINESS: 'google_business',
  FACEBOOK: 'facebook',
  INSTAGRAM: 'instagram',
  WEBSITE: 'website',
};

/**
 * Knowledge carried by an official connection sync (today: opening hours from
 * Google Business or a Facebook page). Ranked above anything read from public
 * pages, below the owner's own confirmation.
 */
export function knowledgeFromOfficialFacts(
  facts: NormalizedProfileFact[],
  syncedAt = new Date().toISOString(),
): BusinessKnowledge {
  const knowledge = emptyBusinessKnowledge();
  const hours = facts.find((fact) => fact.field === 'openingHours' && fact.value.trim());
  if (hours) {
    knowledge.openingHours = {
      value: { text: hours.value.trim() },
      source: OFFICIAL_SOURCE[hours.source],
      confidence: 0.95,
      verified: false,
      updatedAt: syncedAt,
    };
  }
  return knowledge;
}
