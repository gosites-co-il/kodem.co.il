import type { BusinessKnowledge, KnowledgeTopic } from './business-knowledge';

/** One turn in a customer conversation with the business agent. */
export interface AgentMessage {
  role: 'customer' | 'agent';
  text: string;
}

/** What the agent knows about the business, besides the knowledge model. */
export interface AgentBusinessFacts {
  name: string;
  industry?: string;
  description?: string;
  services: string[];
  phones: string[];
  emails: string[];
  addresses: string[];
  website?: string;
  /** Extra instructions written for the agent during business understanding. */
  instructions?: string;
}

export interface AgentTurnInput {
  business: AgentBusinessFacts;
  knowledge: BusinessKnowledge;
  /** Earlier turns, oldest first. */
  history: AgentMessage[];
  /** The customer's new message. */
  message: string;
}

/** Lead details the agent picked up from the conversation so far. */
export interface AgentLeadDetails {
  name?: string;
  phone?: string;
  need?: string;
}

export interface AgentTurnResult {
  reply: string;
  /** False when the agent could not answer from what it knows. */
  answered: boolean;
  /** Knowledge topics the customer asked about that the agent lacks. */
  missingTopics: KnowledgeTopic[];
  /** The agent wants a human to take over. */
  handoff: boolean;
  lead: AgentLeadDetails;
  /** "ai" when the model answered, "fallback" for the keyword answerer. */
  source: 'ai' | 'fallback';
}

/** Longest customer message the agent accepts. */
export const AGENT_MAX_MESSAGE_LENGTH = 1000;
/** Earlier turns passed to the agent. */
export const AGENT_MAX_HISTORY = 12;
