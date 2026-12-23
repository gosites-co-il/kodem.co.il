import type { BusinessDetails, BusinessProfile, ProfileProvenanceField } from '@kodem/contracts';

/** The profile was saved by someone else, or by a sync, since the owner opened it. */
export class BusinessProfileChangedError extends Error {
  constructor() {
    super('The business profile changed since it was read');
    this.name = 'BusinessProfileChangedError';
  }
}

/** Stored when onboarding found no services. Not something the owner wrote. */
const PLACEHOLDER_SERVICE = 'שירות ליבה';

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

/** Where the approval of each detail is kept. */
export const PROVENANCE_FIELD: Record<keyof BusinessDetails, ProfileProvenanceField> = {
  name: 'name',
  industry: 'industry',
  description: 'description',
  website: 'website',
  phones: 'phone',
  emails: 'email',
  addresses: 'address',
  services: 'services',
  products: 'products',
};

export const DETAIL_KEYS = Object.keys(PROVENANCE_FIELD) as (keyof BusinessDetails)[];
