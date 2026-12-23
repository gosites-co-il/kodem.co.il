import {
  emptyBusinessKnowledge,
  type BusinessProfile,
  type BusinessProfileDraft,
  type ProfileFieldStatus,
  type WorkspaceSetupData,
} from '@kodem/contracts';
import { normalizeKey } from '@kodem/workspace/bkm';
import { detailsOf } from './business-profile-edit';
import { classifySocialUrlToEarlySource, domainsMatch, normalizeComparableUrl } from './business-url';
import { applyKnowledgeDraft } from './knowledge-sync';

/**
 * Whether onboarding is still about the business that was approved before.
 * Different websites mean different businesses. Without two websites to
 * compare, a new name is taken as a correction. A social page is compared as a
 * whole address, since every business there shares the domain.
 */
export function isSameBusiness(setup: WorkspaceSetupData, profile: BusinessProfile): boolean {
  const current = setup.business?.websiteUrl?.trim();
  const approved = profile.website?.trim();
  if (!current || !approved) return true;
  if (classifySocialUrlToEarlySource(current) || classifySocialUrlToEarlySource(approved)) {
    return (
      normalizeComparableUrl(current) === normalizeComparableUrl(approved) ||
      normalizeKey(setup.business?.name ?? '') === normalizeKey(profile.name)
    );
  }
  return domainsMatch(current, approved);
}

function withApprovedDetails(
  draft: BusinessProfileDraft | undefined,
  setup: WorkspaceSetupData,
  profile: BusinessProfile,
): BusinessProfileDraft {
  const details = detailsOf(profile);
  const list = (approved: string[], found: string[] | undefined) => (approved.length ? approved : (found ?? []));
  const verified = Object.fromEntries(
    profile.verifiedFields.map((field): [string, ProfileFieldStatus] => [field, 'verified']),
  );
  return {
    ...draft,
    // Name, website and social pages are edited on the details step.
    businessName: setup.business?.name?.trim() || details.name,
    website: setup.business?.websiteUrl?.trim() || details.website || undefined,
    socialProfiles: list(draft?.socialProfiles ?? [], profile.socialProfiles),
    description: details.description || draft?.description,
    industry: details.industry || draft?.industry,
    legalName: profile.legalName ?? draft?.legalName,
    subIndustry: profile.subIndustry ?? draft?.subIndustry,
    logo: profile.logo ?? draft?.logo,
    emails: list(details.emails, draft?.emails),
    phones: list(details.phones, draft?.phones),
    addresses: list(details.addresses, draft?.addresses),
    services: list(details.services, draft?.services),
    products: list(details.products, draft?.products),
    fieldStatus: { ...draft?.fieldStatus, ...verified },
  };
}

/**
 * The owner went back after approving the business. Show what they approved on
 * the approval screen again, next to anything newly found.
 */
export function carryApproved(setup: WorkspaceSetupData, profile: BusinessProfile | null): WorkspaceSetupData {
  if (!profile || !setup.businessReport || !isSameBusiness(setup, profile)) return setup;
  return {
    ...setup,
    businessReport: {
      ...setup.businessReport,
      knowledge: applyKnowledgeDraft(profile.knowledge ?? emptyBusinessKnowledge(), setup.businessReport.knowledge),
    },
    confirmedProfile: withApprovedDetails(setup.confirmedProfile, setup, profile),
  };
}
