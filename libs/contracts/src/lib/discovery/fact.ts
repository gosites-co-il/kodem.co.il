/** Canonical business profile fields discoverable by providers. */
export type BusinessFactField =
  | 'businessName'
  | 'legalName'
  | 'description'
  | 'industry'
  | 'subIndustry'
  | 'website'
  | 'logo'
  | 'language'
  | 'timezone'
  | 'emails'
  | 'phones'
  | 'addresses'
  | 'socialProfiles'
  | 'services'
  | 'products'
  | 'businessCategory'
  | 'openingHours'
  | 'rating'
  | 'reviewCount'
  | 'companySize'
  | 'employeeCount'
  | 'brandTagline'
  | 'keywords'
  | 'whatsapp'
  | 'externalLinks'
  // Business knowledge for the AI agent (see business-knowledge.ts for value shapes).
  /** OpeningHoursEntry[] */
  | 'openingHoursSpec'
  /** string[] */
  | 'serviceAreas'
  /** string, e.g. "₪₪" or "200-400 ILS" */
  | 'priceRange'
  /** PriceItem[] */
  | 'pricing'
  /** FaqItem[] */
  | 'faqs'
  /** PolicyItem[] */
  | 'policies'
  /** string[] */
  | 'paymentMethods';

/** Source taxonomy used by the merge engine for conflict resolution. */
export type BusinessFactSource =
  | 'schema.org'
  | 'google_business'
  | 'open_graph'
  | 'website'
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'tiktok'
  | 'twitter'
  | 'ai_extraction'
  | 'regex'
  | 'user_input'
  | 'sitemap'
  | 'robots'
  | 'wikipedia'
  | 'google_search';

export interface BusinessFact {
  field: BusinessFactField;
  value: unknown;
  source: BusinessFactSource;
  confidence: number;
  verified: boolean;
  timestamp: Date;
  assetId?: string;
  assetType?: string;
}
