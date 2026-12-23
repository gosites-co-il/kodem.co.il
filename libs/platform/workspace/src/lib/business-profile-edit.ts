import {
  emptyBusinessKnowledge,
  parseBusinessKnowledge,
  type BusinessDetails,
  type BusinessProfile,
  type CreateEventInput,
  type PendingFact,
  type WorkspaceId,
} from '@kodem/contracts';
import {
  AgentSettingsRepository,
  BusinessProfileRepository,
  BusinessReportRepository,
  PrismaEventStore,
} from '@kodem/database';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import {
  BusinessProfileChangedError,
  DETAIL_KEYS,
  PROVENANCE_FIELD,
  applyOwnerEdit,
  approveFacts,
  detailsOf,
  pendingFacts,
  readProvenance,
  withSuggestedInstructions,
  writeProvenance,
} from '@kodem/workspace/bkm';

export { BusinessProfileChangedError, detailsOf };

export class BusinessProfileNotFoundError extends Error {
  constructor() {
    super('The workspace has no business profile yet');
    this.name = 'BusinessProfileNotFoundError';
  }
}

export class InvalidBusinessDetailsError extends Error {
  constructor(readonly field: 'details' | 'name' | 'website') {
    super(`Invalid business details: ${field}`);
    this.name = 'InvalidBusinessDetailsError';
  }
}

const MAX_TEXT = 2000;
const MAX_ITEMS = 100;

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

  for (const key of DETAIL_KEYS) {
    const field = PROVENANCE_FIELD[key];
    const isChanged = JSON.stringify(before[key]) !== JSON.stringify(details[key]);
    if (isChanged) changed.push(field);
    if (!isChanged && details[key].length === 0) continue;
    fields[field] = { source: 'USER', verified: true, lastSyncedAt: new Date().toISOString() };
    verified.add(field);
  }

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

function parseFacts(raw: unknown): Pick<PendingFact, 'id' | 'text'>[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((fact) =>
    isRecord(fact) && typeof fact['id'] === 'string' && typeof fact['text'] === 'string'
      ? [{ id: fact['id'], text: fact['text'] }]
      : [],
  );
}

export interface BusinessProfileEdit {
  /** The profile's `revision` when the owner opened it. */
  revision?: unknown;
  knowledge?: unknown;
  details?: unknown;
  /** Facts to approve as they are. They carry their text, so no revision is needed. */
  approve?: unknown;
}

/** The owner edits what the agent knows. The next answer already uses it. */
export class BusinessProfileEditService {
  constructor(
    private readonly profiles: Pick<BusinessProfileRepository, 'findByWorkspace' | 'updateIfUnchanged'> = new BusinessProfileRepository(),
    private readonly events: { emit: (event: CreateEventInput) => Promise<unknown> } = new KodemEventBus(new PrismaEventStore()),
    private readonly reports: Pick<BusinessReportRepository, 'findByWorkspace'> = new BusinessReportRepository(),
    private readonly settings: Pick<AgentSettingsRepository, 'requireApprovedFacts'> = new AgentSettingsRepository(),
  ) {}

  async save(workspaceId: WorkspaceId, by: string, edit: BusinessProfileEdit): Promise<BusinessProfile> {
    const current = await this.profiles.findByWorkspace(workspaceId);
    if (!current) throw new BusinessProfileNotFoundError();
    const facts = parseFacts(edit.approve);
    const edits = edit.details !== undefined || edit.knowledge !== undefined;
    if ((edits || !facts.length) && edit.revision !== current.updatedAt.toISOString()) {
      throw new BusinessProfileChangedError();
    }

    let next = current;
    const fields: string[] = [];
    if (edit.details !== undefined) {
      const applied = applyOwnerDetails(next, parseBusinessDetails(edit.details));
      next = applied.profile;
      fields.push(...applied.changed);
    }
    if (isKnowledge(edit.knowledge)) {
      // The owner was shown the suggested instructions, so saving must not read them as their own text.
      const shown = withSuggestedInstructions(
        next.knowledge ?? emptyBusinessKnowledge(),
        await this.reports.findByWorkspace(workspaceId),
      );
      next = {
        ...next,
        knowledge: applyOwnerEdit(shown, parseBusinessKnowledge(edit.knowledge)),
      };
      fields.push('knowledge');
    }
    if (facts.length) {
      next = approveFacts(next, facts);
      fields.push(...facts.map((fact) => fact.id));
    }
    if (next === current) return current;

    const saved = await this.profiles.updateIfUnchanged({ ...next, version: current.version + 1 }, current.updatedAt);
    if (!saved) throw new BusinessProfileChangedError();
    if (!pendingFacts(next).length) await this.settings.requireApprovedFacts(workspaceId);
    await this.events.emit({
      type: EVENT_TYPES.BUSINESS_PROFILE_FIELD_UPDATED,
      workspaceId,
      payload: { workspaceId, by, fields },
    });
    return (await this.profiles.findByWorkspace(workspaceId)) ?? next;
  }
}
