import { createId, type BusinessCandidate, type WorkspaceId } from '@kodem/contracts';
import { getPrismaClient } from './client';

export interface BusinessSearchReservation {
  /** Null when a guest search reserves its IP slot before the workspace exists. */
  workspaceId: WorkspaceId | null;
  ipHash: string;
  queryKey: string;
}

export interface BusinessSearchCompletion {
  status: 'done' | 'failed';
  candidates?: BusinessCandidate[];
}

/** Records marketing-hero business searches: per-IP rate limit and result cache. */
export class BusinessSearchLogRepository {
  private readonly db = getPrismaClient();

  /** Inserts a 'running' row up front so concurrent searches count against the limit. */
  async reserve(input: BusinessSearchReservation): Promise<string> {
    const id = createId('bsl');
    await this.db.businessSearchLog.create({
      data: {
        id,
        workspaceId: input.workspaceId,
        ipHash: input.ipHash,
        queryKey: input.queryKey,
        status: 'running',
        result: null,
      },
    });
    return id;
  }

  /** Links a reservation taken before provisioning to its new workspace. */
  async attachWorkspace(id: string, workspaceId: WorkspaceId): Promise<void> {
    await this.db.businessSearchLog.update({ where: { id }, data: { workspaceId } });
  }

  async complete(id: string, input: BusinessSearchCompletion): Promise<void> {
    await this.db.businessSearchLog.update({
      where: { id },
      data: {
        status: input.status,
        result:
          input.status === 'done' && input.candidates ? JSON.stringify(input.candidates) : null,
      },
    });
  }

  async countByIpSince(ipHash: string, since: Date): Promise<number> {
    return this.db.businessSearchLog.count({
      where: { ipHash, createdAt: { gte: since } },
    });
  }

  /** The latest successful result for this query since `since`, or null. */
  async findCached(queryKey: string, since: Date): Promise<BusinessCandidate[] | null> {
    const row = await this.db.businessSearchLog.findFirst({
      where: { queryKey, status: 'done', result: { not: null }, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      select: { result: true },
    });
    return row?.result ? parseCandidates(row.result) : null;
  }
}

const ASSET_CONFIDENCE = ['high', 'medium', 'low'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isCandidate(value: unknown): value is BusinessCandidate {
  if (!isRecord(value)) return false;
  if (typeof value['id'] !== 'string' || typeof value['name'] !== 'string') return false;
  if (!['category', 'city', 'address', 'phone'].every((key) => isOptionalString(value[key]))) {
    return false;
  }
  const assets = value['assets'];
  const conflicts = value['conflicts'];
  if (!Array.isArray(assets) || !Array.isArray(conflicts)) return false;
  if (!conflicts.every((item) => typeof item === 'string')) return false;
  return assets.every(
    (asset) =>
      isRecord(asset) &&
      typeof asset['type'] === 'string' &&
      typeof asset['url'] === 'string' &&
      typeof asset['confidence'] === 'string' &&
      ASSET_CONFIDENCE.includes(asset['confidence']) &&
      isOptionalString(asset['handle']) &&
      isOptionalString(asset['evidence']),
  );
}

function parseCandidates(raw: string): BusinessCandidate[] | null {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every(isCandidate) ? value : null;
  } catch {
    return null;
  }
}
