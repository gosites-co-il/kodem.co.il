import {
  emptyBusinessKnowledge,
  parseBusinessKnowledge,
  type BusinessDetails,
  type BusinessProfile,
  type CreateEventInput,
  type ProfileProvenanceField,
  type WorkspaceId,
} from '@kodem/contracts';
import { BusinessProfileRepository, PrismaEventStore } from '@kodem/database';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import { applyOwnerEdit } from '@kodem/workspace/bkm';
import { readProvenance, writeProvenance } from './profile-merge';

export class BusinessProfileNotFoundError extends Error {
  constructor() {
    super('The workspace has no business profile yet');
    this.name = 'BusinessProfileNotFoundError';
  }
}

/** The profile was saved by someone else, or by a sync, since the owner opened it. */
export class BusinessProfileChangedError extends Error {
  constructor() {
    super('The business profile changed since it was read');
    this.name = 'BusinessProfileChangedError';
  }
}

export class InvalidBusinessDetailsError extends Error {
  constructor(readonly field: 'details' | 'name' | 'website') {
    super(`Invalid business details: ${field}`);
    this.name = 'InvalidBusinessDetailsError';
  }
}

/** Stored when onboarding found no services. Not something the owner wrote. */
const PLACEHOLDER_SERVICE = 'שירות ליבה';
const MAX_TEXT = 2000;
const MAX_ITEMS = 100;

export function detailsOf(profile: BusinessProfile): BusinessDetails {
  return {
    name: profile.name,
    industry: profile.industry ?? '',
    description: profile.description ?? '',
    website: profile.website ?? '',
    phones: profile.phones,
    emails: profile.emails,
    addresses: profile.addresses,
    services: profile.services.filter((item) => item !== PLACEHOLDER_SERVICE),
    products: profile.products,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '';
}

function list(value: unknown): string[] {
  if (!Array.isArray(value)) throw new InvalidBusinessDetailsError('details');
  return [...new Set(value.map(text).filter(Boolean))].slice(0, MAX_ITEMS);
}

/** The website is shown as a link, so only http(s) addresses are accepted. */
function website(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const url = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  if (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url)) throw new InvalidBusinessDetailsError('website');
  return url;
}

export function parseBusinessDetails(raw: unknown): BusinessDetails {
  if (!isRecord(raw)) throw new InvalidBusinessDetailsError('details');
  const name = text(raw['name']);
  if (!name) throw new InvalidBusinessDetailsError('name');
  return {
    name,
    industry: text(raw['industry']),
    description: text(raw['description']),
    website: website(raw['website']),
    phones: list(raw['phones']),
    emails: list(raw['emails']),
    addresses: list(raw['addresses']),
    services: list(raw['services']),
    products: list(raw['products']),
  };
}

const PROVENANCE_FIELD: Record<Exclude<keyof BusinessDetails, 'products'>, ProfileProvenanceField> = {
  name: 'name',
  industry: 'industry',
  description: 'description',
  website: 'website',
  phones: 'phone',
  emails: 'email',
  addresses: 'address',
  services: 'services',
};

/**
 * Save the details form. Saving confirms everything the owner saw in it;
 * a detail they emptied stays empty. What was empty and stayed empty may
 * still be filled by a sync.
 */
export function applyOwnerDetails(
  profile: BusinessProfile,
  details: BusinessDetails,
): { profile: BusinessProfile; changed: string[] } {
  const before = detailsOf(profile);
  const state = readProvenance(profile);
  const fields = { ...state.fields };
  const verified = new Set(profile.verifiedFields);
  const changed: string[] = [];

  for (const key of Object.keys(PROVENANCE_FIELD) as (keyof typeof PROVENANCE_FIELD)[]) {
    const field = PROVENANCE_FIELD[key];
    const isChanged = JSON.stringify(before[key]) !== JSON.stringify(details[key]);
    if (isChanged) changed.push(field);
    if (!isChanged && details[key].length === 0) continue;
    fields[field] = { source: 'USER', verified: true, lastSyncedAt: new Date().toISOString() };
    verified.add(field);
  }
  if (JSON.stringify(before.products) !== JSON.stringify(details.products)) changed.push('products');

  return {
    changed,
    profile: writeProvenance(
      {
        ...profile,
        ...details,
        industry: details.industry || undefined,
        description: details.description || undefined,
        website: details.website || undefined,
        verifiedFields: [...verified],
      },
      { ...state, fields },
    ),
  };
}

/** A partial or malformed body must never read as "the owner removed everything". */
function isKnowledge(raw: unknown): boolean {
  return (
    isRecord(raw) &&
    raw['version'] === 1 &&
    ['serviceAreas', 'pricing', 'faqs', 'policies', 'advantages', 'paymentMethods'].every((key) => Array.isArray(raw[key]))
  );
}

export interface BusinessProfileEdit {
  /** The profile's `revision` when the owner opened it. */
  revision?: unknown;
  knowledge?: unknown;
  details?: unknown;
}

/** The owner edits what the agent knows. The next answer already uses it. */
export class BusinessProfileEditService {
  constructor(
    private readonly profiles: Pick<BusinessProfileRepository, 'findByWorkspace' | 'updateIfUnchanged'> = new BusinessProfileRepository(),
    private readonly events: { emit: (event: CreateEventInput) => Promise<unknown> } = new KodemEventBus(new PrismaEventStore()),
  ) {}

  async save(workspaceId: WorkspaceId, by: string, edit: BusinessProfileEdit): Promise<BusinessProfile> {
    const current = await this.profiles.findByWorkspace(workspaceId);
    if (!current) throw new BusinessProfileNotFoundError();
    if (edit.revision !== current.updatedAt.toISOString()) throw new BusinessProfileChangedError();

    let next = current;
    const fields: string[] = [];
    if (edit.details !== undefined) {
      const applied = applyOwnerDetails(next, parseBusinessDetails(edit.details));
      next = applied.profile;
      fields.push(...applied.changed);
    }
    if (isKnowledge(edit.knowledge)) {
      next = {
        ...next,
        knowledge: applyOwnerEdit(next.knowledge ?? emptyBusinessKnowledge(), parseBusinessKnowledge(edit.knowledge)),
      };
      fields.push('knowledge');
    }
    if (next === current) return current;

    const saved = await this.profiles.updateIfUnchanged({ ...next, version: current.version + 1 }, current.updatedAt);
    if (!saved) throw new BusinessProfileChangedError();
    await this.events.emit({
      type: EVENT_TYPES.BUSINESS_PROFILE_FIELD_UPDATED,
      workspaceId,
      payload: { workspaceId, by, fields },
    });
    return (await this.profiles.findByWorkspace(workspaceId)) ?? next;
  }
}
