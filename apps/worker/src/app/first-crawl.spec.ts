import type { KodemEvent } from '@kodem/contracts';
import { EVENT_TYPES } from '@kodem/events';
import { opensWorkspace } from './event-processor.service';

const event = (type: string, payload: unknown = {}) => ({ type, payload }) as KodemEvent;

describe('opensWorkspace', () => {
  it('is an approved business, or a guest who signed up', () => {
    expect(opensWorkspace(event(EVENT_TYPES.WORKSPACE_CREATED))).toBe(true);
    expect(opensWorkspace(event(EVENT_TYPES.WORKSPACE_UPDATED, { claimed: true }))).toBe(true);
    expect(opensWorkspace(event(EVENT_TYPES.WORKSPACE_UPDATED, { discovered: true }))).toBe(false);
    expect(opensWorkspace(event(EVENT_TYPES.LEAD_CREATED, { claimed: true }))).toBe(false);
  });
});
