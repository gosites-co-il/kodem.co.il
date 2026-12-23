import { Auditable } from './types';
import { WorkspaceId } from './ids';
import type { BusinessUnderstanding } from './business-intelligence/understanding';
import type { ProfileFieldStatus } from './sourced-value';
import type { BusinessKnowledge, KnowledgeTopic } from './business-knowledge';
import type { BiQuestion } from './business-intelligence/questions';

/** Where a canonical profile field came from. */
export type ProfileFieldSource =
  | 'USER'
  | 'GOOGLE_BUSINESS'
  | 'FACEBOOK'
  | 'INSTAGRAM'
  | 'WEBSITE';

export type ProfileProvenanceField =
  | 'name'
  | 'description'
  | 'industry'
  | 'website'
  | 'phone'
  | 'email'
  | 'address'
  | 'openingHours'
  | 'socialProfile'
  | 'services'
  | 'products';

export interface ProfileFieldProvenance {
  source: ProfileFieldSource;
  connectionId?: string;
  resourceId?: string;
  verified: boolean;
  lastSyncedAt?: string;
}

export type ProfileSyncStatus = 'success' | 'partial' | 'failed';

export interface ProfileProvenanceState {
  fields: Partial<Record<ProfileProvenanceField, ProfileFieldProvenance>>;
  lastSyncAt?: string;
  lastSyncStatus?: ProfileSyncStatus;
  lastSyncMessage?: string;
  extras?: {
    openingHours?: string;
  };
}

export interface BusinessRecordField {
  key: string;
  label: string;
  value: string;
  sourceLabel: string;
}

/** The basic facts about the business that the owner can edit. */
export interface BusinessDetails {
  name: string;
  industry: string;
  description: string;
  website: string;
  phones: string[];
  emails: string[];
  addresses: string[];
  services: string[];
  products: string[];
}

/** A fact Kodem found that the owner has not approved, so it does not reach customers. */
export interface PendingFact {
  /** Stable while the fact exists, e.g. "details:phones" or "pricing:תספורת". */
  id: string;
  topic: KnowledgeTopic | Exclude<keyof BusinessDetails, 'name'>;
  text: string;
}

export interface BusinessRecordView {
  /** Sent back when saving, so an edit made on an old copy is refused. Missing until the profile exists. */
  revision?: string;
  /** Editable details. Missing until the profile exists. */
  details?: BusinessDetails;
  /** Everything that waits for the owner's approval. Missing until the profile exists. */
  pending?: PendingFact[];
  crawling: boolean;
  syncStatus?: ProfileSyncStatus;
  syncMessage?: string;
  syncedAt?: string;
  sections: {
    identity: BusinessRecordField[];
    contacts: BusinessRecordField[];
    offers: BusinessRecordField[];
    hours: BusinessRecordField[];
  };
  understandingSummary?: string;
  /** What the agent knows: stored on the profile, or the onboarding draft before approval. */
  knowledge: BusinessKnowledge;
  /** Topics the agent can't answer about yet, most important first. */
  knowledgeGaps: KnowledgeTopic[];
  /** Share of knowledge topics the agent can answer from what the owner approved, 0..1. */
  knowledgeCoverage: number;
  /** Questions for the owner from the AI reading, minus what's already known. */
  questions: BiQuestion[];
}

export interface BusinessTryFact {
  field: string;
  value: string;
  source: string;
}

export interface BusinessTryAsset {
  type: string;
  url: string;
  status: string;
}

export interface BusinessTryResult {
  provider: {
    provider: string;
    model: string | null;
    configured: boolean;
  };
  facts: BusinessTryFact[];
  assets: BusinessTryAsset[];
  understanding: BusinessUnderstanding | null;
  error: string | null;
}

/** Extensible business identity — source of truth for all Kodem modules. */
export interface BusinessProfile extends Auditable {
  workspaceId: WorkspaceId;
  /** Primary display name (businessName). */
  name: string;
  legalName?: string;
  description?: string;
  industry?: string;
  subIndustry?: string;
  website?: string;
  logo?: string;
  language?: string;
  timezone?: string;
  emails: string[];
  phones: string[];
  addresses: string[];
  socialProfiles: string[];
  services: string[];
  products: string[];
  classification?: string;
  communicationChannels: string[];
  hypotheses: string[];
  confidenceScore?: number;
  verifiedFields: string[];
  /** Raw discovery payload snapshot for audit / re-enrichment. */
  sourceData?: Record<string, unknown>;
  /**
   * Structured knowledge for the AI agent. Always present when read from the
   * database. When undefined on write, the stored knowledge is left unchanged,
   * so profile updates that don't deal with knowledge never wipe it.
   */
  knowledge?: BusinessKnowledge;
  version: number;
}

/** Draft profile during setup — before persistence. */
export interface BusinessProfileDraft {
  businessName: string;
  legalName?: string;
  description?: string;
  industry?: string;
  subIndustry?: string;
  website?: string;
  logo?: string;
  language?: string;
  timezone?: string;
  emails: string[];
  phones: string[];
  addresses: string[];
  socialProfiles: string[];
  services: string[];
  products: string[];
  fieldStatus: Partial<Record<string, ProfileFieldStatus>>;
}
