import { InsightId, WorkspaceId } from './ids';

export interface Insight {
  id: InsightId;
  workspaceId: WorkspaceId;
  title: string;
  what: string;
  why: string;
  confidence: number;
  supportingData: Record<string, unknown>;
  createdAt: Date;
}

export interface InsightDraft {
  /** Stable rule id (e.g. "no_messaging_channel"); recommendations key on it. */
  key?: string;
  title: string;
  what: string;
  why: string;
  confidence: number;
  supportingData: Record<string, unknown>;
}

export interface InsightEngineOutputDraft {
  insights: InsightDraft[];
}
