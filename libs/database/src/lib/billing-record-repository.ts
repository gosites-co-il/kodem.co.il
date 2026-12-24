import {
  createId,
  type BillingDocumentType,
  type BillingPaymentMethod,
  type BillingRecord,
  type BillingRecordInput,
  type BillingRecordStatus,
  type WorkspaceId,
} from '@kodem/contracts';
import { getPrismaClient, type Prisma } from './client';

type BillingRecordRow = Prisma.BillingRecordGetPayload<object>;

function mapRow(row: BillingRecordRow): BillingRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId as WorkspaceId,
    description: row.description,
    amount: row.amount,
    currency: 'ILS',
    status: row.status as BillingRecordStatus,
    chargedOn: row.chargedOn.toISOString().slice(0, 10),
    paymentMethod: row.paymentMethod as BillingPaymentMethod | null,
    documentType: row.documentType as BillingDocumentType | null,
    documentNumber: row.documentNumber,
    documentUrl: row.documentUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

function toData(input: BillingRecordInput) {
  return { ...input, chargedOn: new Date(`${input.chargedOn}T00:00:00Z`) };
}

export class BillingRecordRepository {
  private readonly db = getPrismaClient();

  async listByWorkspace(workspaceId: WorkspaceId): Promise<BillingRecord[]> {
    const rows = await this.db.billingRecord.findMany({
      where: { workspaceId },
      orderBy: [{ chargedOn: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(mapRow);
  }

  async create(workspaceId: WorkspaceId, input: BillingRecordInput): Promise<BillingRecord> {
    return mapRow(
      await this.db.billingRecord.create({
        data: { id: createId<'BillingRecordId'>('bill'), workspaceId, ...toData(input) },
      }),
    );
  }

  /** False when the workspace has no such record. */
  async update(workspaceId: WorkspaceId, id: string, input: BillingRecordInput): Promise<boolean> {
    const { count } = await this.db.billingRecord.updateMany({
      where: { id, workspaceId },
      data: toData(input),
    });
    return count > 0;
  }

  async delete(workspaceId: WorkspaceId, id: string): Promise<boolean> {
    const { count } = await this.db.billingRecord.deleteMany({ where: { id, workspaceId } });
    return count > 0;
  }
}
