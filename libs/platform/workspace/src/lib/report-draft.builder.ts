import type {
  BusinessProfileDraft,
  BusinessReport,
  BusinessReportDraft,
  DiscoveredBusinessInfo,
  WorkspaceId,
} from '@kodem/contracts';

/** A report with nothing in it: discovery is still running, failed, or never ran. */
export function emptyReportDraft(
  workspaceId: WorkspaceId,
  status: BusinessReportDraft['status'],
): BusinessReportDraft {
  return {
    workspaceId,
    facts: [],
    understanding: {
      businessSummary: { value: '', confidence: 0, source: 'facts' },
      industry: { value: '', confidence: 0, source: 'facts' },
      businessModel: { value: '', confidence: 0, source: 'facts' },
      targetAudience: { value: '', confidence: 0, source: 'facts' },
      idealCustomer: { value: '', confidence: 0, source: 'facts' },
      mainServices: { value: [], confidence: 0, source: 'facts' },
      products: { value: [], confidence: 0, source: 'facts' },
      uniqueSellingProposition: { value: '', confidence: 0, source: 'facts' },
      competitiveAdvantages: { value: [], confidence: 0, source: 'facts' },
      brandVoice: { value: '', confidence: 0, source: 'facts' },
      keywords: { value: [], confidence: 0, source: 'facts' },
      customerJourney: { value: '', confidence: 0, source: 'facts' },
      marketingChannels: { value: [], confidence: 0, source: 'facts' },
      confidence: 0,
      missingInformation: [],
    },
    recommendations: [],
    questions: [],
    confidence: 0,
    generatedAt: new Date(),
    status,
  };
}

/** Build a reviewable profile draft from BI report + discovery snapshot. */
export function buildProfileDraftFromReport(
  report: BusinessReport | BusinessReportDraft,
  discovered?: DiscoveredBusinessInfo,
): BusinessProfileDraft {
  const u = report.understanding;
  const nameFact = report.facts.find((f) => f.field === 'businessName');
  const websiteFact = report.facts.find((f) => f.field === 'website');

  const emails = report.facts
    .filter((f) => f.field === 'emails' && Array.isArray(f.value))
    .flatMap((f) => f.value as string[]);
  const phones = report.facts
    .filter((f) => f.field === 'phones' && Array.isArray(f.value))
    .flatMap((f) => f.value as string[]);

  const draft: BusinessProfileDraft = {
    businessName:
      (typeof nameFact?.value === 'string' ? nameFact.value : undefined) ??
      u.businessSummary.value.split(':').pop()?.trim() ??
      discovered?.businessName?.value ??
      '',
    legalName: discovered?.legalName?.value,
    description: u.businessSummary.value,
    industry: u.industry.value,
    subIndustry: u.subIndustry?.value,
    website:
      (typeof websiteFact?.value === 'string' ? websiteFact.value : undefined) ??
      discovered?.website?.value,
    logo: discovered?.logo?.value ?? discovered?.logoUrl,
    language: discovered?.language?.value,
    timezone: 'Asia/Jerusalem',
    emails: emails.length ? emails : (discovered?.emails?.value ?? []),
    phones: phones.length ? phones : (discovered?.phones?.value ?? []),
    addresses: discovered?.addresses?.value ?? [],
    socialProfiles: discovered?.socialProfiles?.value ?? [],
    services: u.mainServices.value.length
      ? u.mainServices.value
      : (discovered?.services?.value ?? []),
    products: u.products.value.length
      ? u.products.value
      : (discovered?.products?.value ?? []),
    fieldStatus: {},
  };

  const fields: Array<[string, unknown]> = [
    ['businessName', draft.businessName],
    ['description', draft.description],
    ['industry', draft.industry],
    ['website', draft.website],
    ['services', draft.services],
    ['products', draft.products],
  ];

  for (const [key, value] of fields) {
    const hasValue = Array.isArray(value)
      ? value.length > 0
      : typeof value === 'string'
        ? value.trim().length > 0
        : Boolean(value);
    draft.fieldStatus[key] = hasValue ? 'detected' : 'missing';
  }

  return draft;
}

/** The draft comes back from the client, so the workspace it names is never trusted. */
export function reportFromDraft(workspaceId: WorkspaceId, draft: BusinessReportDraft): BusinessReport {
  const { status: _status, fieldApprovals: _approvals, ...report } = draft;
  return { ...report, workspaceId };
}
