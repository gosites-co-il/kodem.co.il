import {
  emptyBusinessKnowledge,
  type AgentBusinessFacts,
  type BusinessKnowledge,
  type BusinessProfile,
  type BusinessReport,
} from '@kodem/contracts';

/** What the agent knows about a business, from its saved profile and report. */
export function agentBusinessFacts(
  profile: BusinessProfile,
  report?: Pick<BusinessReport, 'understanding'> | null,
): { business: AgentBusinessFacts; knowledge: BusinessKnowledge } {
  return {
    business: {
      name: profile.name,
      industry: profile.industry,
      description: profile.description,
      services: [...profile.services, ...profile.products],
      phones: profile.phones,
      emails: profile.emails,
      addresses: profile.addresses,
      website: profile.website,
      instructions: report?.understanding?.agentPlan?.systemPrompt || undefined,
    },
    knowledge: profile.knowledge ?? emptyBusinessKnowledge(),
  };
}
