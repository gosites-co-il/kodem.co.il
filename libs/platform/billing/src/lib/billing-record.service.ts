import {
  validateBillingRecord,
  type AuditAction,
  type BillingRecord,
  type BillingRecordInput,
  type UserId,
  type WorkspaceId,
} from '@kodem/contracts';
import { BillingRecordRepository } from '@kodem/database';
import { AuditService } from '@kodem/platform/audit';

export class InvalidBillingRecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBillingRecordError';
  }
}

export class BillingRecordNotFoundError extends Error {
  constructor() {
    super('החיוב לא נמצא');
    this.name = 'BillingRecordNotFoundError';
  }
}

export interface BillingSummary {
  records: BillingRecord[];
  paidTotal: number;
  openTotal: number;
}

/** Charges and documents the platform team keeps for a workspace. */
export class BillingRecordService {
  constructor(
    private readonly records: Pick<
      BillingRecordRepository,
      'listByWorkspace' | 'create' | 'update' | 'delete'
    > = new BillingRecordRepository(),
    private readonly audit: Pick<AuditService, 'record'> = new AuditService(),
  ) {}

  async summary(workspaceId: WorkspaceId): Promise<BillingSummary> {
    const records = await this.records.listByWorkspace(workspaceId);
    const total = (status: BillingRecord['status']) =>
      records.filter((r) => r.status === status).reduce((sum, r) => sum + r.amount, 0);
    return { records, paidTotal: total('paid'), openTotal: total('open') };
  }

  async create(workspaceId: WorkspaceId, input: unknown, actorId: UserId): Promise<void> {
    const record = parse(input);
    const created = await this.records.create(workspaceId, record);
    await this.log('billing.record_created', workspaceId, created.id, actorId, record);
  }

  async update(workspaceId: WorkspaceId, id: string, input: unknown, actorId: UserId): Promise<void> {
    const record = parse(input);
    if (!(await this.records.update(workspaceId, id, record))) throw new BillingRecordNotFoundError();
    await this.log('billing.record_updated', workspaceId, id, actorId, record);
  }

  async remove(workspaceId: WorkspaceId, id: string, actorId: UserId): Promise<void> {
    if (!(await this.records.delete(workspaceId, id))) throw new BillingRecordNotFoundError();
    await this.log('billing.record_deleted', workspaceId, id, actorId);
  }

  private async log(
    action: AuditAction,
    workspaceId: WorkspaceId,
    targetId: string,
    actorId: UserId,
    record?: BillingRecordInput,
  ): Promise<void> {
    await this.audit.record({
      workspaceId,
      actorId,
      targetId,
      action,
      ...(record ? { metadata: { amount: record.amount, status: record.status } } : {}),
    });
  }
}

function parse(input: unknown): BillingRecordInput {
  const result = validateBillingRecord(input);
  if (result.ok === false) throw new InvalidBillingRecordError(result.message);
  return result.record;
}
