import {
  emptyBusinessKnowledge,
  type AgentBusinessFacts,
  type BusinessDetails,
  type BusinessKnowledge,
  type BusinessProfile,
  type BusinessReport,
  type PendingFact,
} from '@kodem/contracts';
import { BusinessProfileChangedError, DETAIL_KEYS, PROVENANCE_FIELD, detailsOf } from './business-details';
import { approvedKnowledge, confirmKnowledge, pendingKnowledge } from './knowledge-approval';
import { readProvenance, writeProvenance } from './profile-provenance';

const DETAIL_PREFIX = 'details:';

/**
 * Details the owner has not approved. Only the owner's own mark counts:
 * `verifiedFields` is also written by the website scan. The name always
 * reaches the agent, so it never waits for approval.
 */
export function unapprovedDetails(profile: BusinessProfile): Exclude<keyof BusinessDetails, 'name'>[] {
  const details = detailsOf(profile);
  const { fields } = readProvenance(profile);
  return DETAIL_KEYS.filter(
    (key): key is Exclude<keyof BusinessDetails, 'name'> =>
      key !== 'name' && details[key].length > 0 && fields[PROVENANCE_FIELD[key]]?.source !== 'USER',
  );
}

/**
 * What the agent answers customers from. With `approvedOnly: false` facts that
 * wait for approval are included; instructions the owner did not approve never are.
 */
export function agentKnowledge(
  profile: BusinessProfile,
  { approvedOnly = true }: { approvedOnly?: boolean } = {},
): { business: AgentBusinessFacts; knowledge: BusinessKnowledge } {
  const stored = profile.knowledge ?? emptyBusinessKnowledge();
  const details = detailsOf(profile);
  if (approvedOnly) {
    for (const key of unapprovedDetails(profile)) Object.assign(details, { [key]: Array.isArray(details[key]) ? [] : '' });
  }
  return {
    business: {
      name: details.name,
      services: [...details.services, ...details.products],
      phones: details.phones,
      emails: details.emails,
      addresses: details.addresses,
      ...(details.industry ? { industry: details.industry } : {}),
      ...(details.description ? { description: details.description } : {}),
      ...(details.website ? { website: details.website } : {}),
      ...(stored.instructions?.verified ? { instructions: stored.instructions.value } : {}),
    },
    knowledge: approvedOnly ? approvedKnowledge(stored) : stored,
  };
}

/** Every fact that waits for the owner's approval. */
export function pendingFacts(profile: BusinessProfile): PendingFact[] {
  const details = detailsOf(profile);
  return [
    ...unapprovedDetails(profile).map((key): PendingFact => {
      const value = details[key];
      return { id: `${DETAIL_PREFIX}${key}`, topic: key, text: Array.isArray(value) ? value.join(', ') : value };
    }),
    ...pendingKnowledge(profile.knowledge ?? emptyBusinessKnowledge()),
  ];
}

/** Approve facts the owner saw. One that changed or disappeared since is refused. */
export function approveFacts(
  profile: BusinessProfile,
  facts: readonly Pick<PendingFact, 'id' | 'text'>[],
  now = new Date().toISOString(),
): BusinessProfile {
  const pending = new Map(pendingFacts(profile).map((fact) => [fact.id, fact.text]));
  if (facts.some((fact) => pending.get(fact.id) !== fact.text)) throw new BusinessProfileChangedError();

  const ids = facts.map((fact) => fact.id);
  const approved = DETAIL_KEYS.filter((key) => ids.includes(`${DETAIL_PREFIX}${key}`)).map((key) => PROVENANCE_FIELD[key]);
  const state = readProvenance(profile);
  const fields = { ...state.fields };
  for (const field of approved) fields[field] = { source: 'USER', verified: true, lastSyncedAt: now };
  return writeProvenance(
    {
      ...profile,
      verifiedFields: [...new Set([...profile.verifiedFields, ...approved])],
      knowledge: confirmKnowledge(profile.knowledge ?? emptyBusinessKnowledge(), ids, now),
    },
    { ...state, fields },
  );
}

/** Until the owner decides, offer the instructions written during onboarding. */
export function withSuggestedInstructions(
  knowledge: BusinessKnowledge,
  report?: Pick<BusinessReport, 'understanding'> | null,
): BusinessKnowledge {
  const value = report?.understanding?.agentPlan?.systemPrompt?.trim();
  if (!value || knowledge.instructions || knowledge.removed?.includes('instructions')) return knowledge;
  return { ...knowledge, instructions: { value, source: 'ai', confidence: 0.5, verified: false } };
}
