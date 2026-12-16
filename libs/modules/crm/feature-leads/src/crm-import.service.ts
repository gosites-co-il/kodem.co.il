import {
  CRM_IMPORT_CHUNK_SIZE,
  type CrmImportRequest,
  type CrmImportResult,
  planCrmImport,
  type WorkspaceId,
} from '@kodem/contracts';
import { CrmImportRepository, CrmSettingsRepository, PrismaEventStore } from '@kodem/database';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import { workspaceCrmStages } from './index';

/** The request is not something the import accepts. */
export class InvalidCrmImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCrmImportError';
  }
}

type CrmImportDeps = {
  imports: Pick<CrmImportRepository, 'existing' | 'apply'>;
  settings: Pick<CrmSettingsRepository, 'find'>;
  eventBus: Pick<KodemEventBus, 'emit'>;
};

/**
 * Import one chunk of CSV rows as leads or contacts. Rows with a phone or
 * email already in the workspace fill in what that record is missing
 * instead of creating a duplicate. New leads start in the first stage.
 */
export class CrmImportService {
  private readonly imports: CrmImportDeps['imports'];
  private readonly settings: CrmImportDeps['settings'];
  private readonly eventBus: CrmImportDeps['eventBus'];

  constructor(deps: Partial<CrmImportDeps> = {}) {
    this.imports = deps.imports ?? new CrmImportRepository();
    this.settings = deps.settings ?? new CrmSettingsRepository();
    this.eventBus = deps.eventBus ?? new KodemEventBus(new PrismaEventStore());
  }

  async import(workspaceId: WorkspaceId, request: CrmImportRequest): Promise<CrmImportResult> {
    if (request?.kind !== 'leads' && request?.kind !== 'contacts') {
      throw new InvalidCrmImportError('סוג ייבוא לא תקין');
    }
    if (!Array.isArray(request.rows) || request.rows.length === 0) {
      throw new InvalidCrmImportError('אין שורות לייבוא');
    }
    if (request.rows.length > CRM_IMPORT_CHUNK_SIZE) {
      throw new InvalidCrmImportError(`אפשר לשלוח עד ${CRM_IMPORT_CHUNK_SIZE} שורות בכל בקשה`);
    }
    const rows = request.rows.map((row) => {
      const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : undefined);
      const r = (row ?? {}) as Record<string, unknown>;
      return { name: text(r['name']), phone: text(r['phone']), email: text(r['email']), notes: text(r['notes']), source: text(r['source']) };
    });
    const firstRow = Number.isInteger(request.firstRow) && (request.firstRow ?? 0) > 0 ? (request.firstRow as number) : 1;

    const existing = await this.imports.existing(request.kind, workspaceId);
    const plan = planCrmImport(rows, existing, firstRow);
    const stages = request.kind === 'leads' ? await workspaceCrmStages(workspaceId, this.settings) : [];
    await this.imports.apply(request.kind, workspaceId, plan, stages[0]?.id ?? 'new');

    const result: CrmImportResult = {
      created: plan.creates.length,
      existing: plan.existing,
      updated: plan.updates.length,
      skipped: plan.skippedRows.length,
      skippedRows: plan.skippedRows.slice(0, 50),
    };
    if (result.created || result.updated) {
      await this.eventBus.emit({
        type: EVENT_TYPES.CRM_IMPORTED,
        workspaceId,
        payload: { kind: request.kind, created: result.created, updated: result.updated, skipped: result.skipped },
      });
    }
    return result;
  }
}
