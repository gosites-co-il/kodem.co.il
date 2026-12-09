export class BusinessSearchRateLimitedError extends Error {
  constructor() {
    super('Business search rate limit reached');
    this.name = 'BusinessSearchRateLimitedError';
  }
}

export class BusinessSearchNotConfiguredError extends Error {
  constructor() {
    super('Business search is not configured');
    this.name = 'BusinessSearchNotConfiguredError';
  }
}

export class BusinessCandidateNotFoundError extends Error {
  constructor(candidateId: string) {
    super(`Business candidate not found: ${candidateId}`);
    this.name = 'BusinessCandidateNotFoundError';
  }
}
