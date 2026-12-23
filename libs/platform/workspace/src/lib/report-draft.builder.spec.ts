import type { BusinessReportDraft, WorkspaceId } from '@kodem/contracts';
import { reportFromDraft } from './report-draft.builder';

describe('reportFromDraft', () => {
  it('belongs to the workspace that saves it, whatever the draft says', () => {
    const draft = { workspaceId: 'ws_other', status: 'completed' } as unknown as BusinessReportDraft;
    expect(reportFromDraft('ws_mine' as WorkspaceId, draft).workspaceId).toBe('ws_mine');
  });
});
