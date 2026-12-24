import type { BillingRecord, UserId, WorkspaceId } from '@kodem/contracts';
import {
  BillingRecordNotFoundError,
  BillingRecordService,
  InvalidBillingRecordError,
} from './billing-record.service';

const WS = 'ws_1' as WorkspaceId;
const ADMIN = 'usr_1' as UserId;
const valid = {
  description: 'Starter, ינואר',
  amount: 9900,
  status: 'paid',
  chargedOn: '2026-12-01',
  paymentMethod: 'card',
  documentType: 'invoice_receipt',
  documentNumber: '1001',
  documentUrl: 'https://example.test/1001.pdf',
};

function setup(rows: Partial<BillingRecord>[] = [], found = true) {
  const repo = {
    listByWorkspace: jest.fn(async () => rows as BillingRecord[]),
    create: jest.fn(async () => ({ id: 'bill_1' }) as BillingRecord),
    update: jest.fn(async () => found),
    delete: jest.fn(async () => found),
  };
  const audit = { record: jest.fn() };
  return { repo, audit, service: new BillingRecordService(repo, audit) };
}

describe('BillingRecordService', () => {
  it('sums only paid charges as paid and only open ones as open', async () => {
    const { service } = setup([
      { status: 'paid', amount: 100 },
      { status: 'paid', amount: 50 },
      { status: 'open', amount: 30 },
      { status: 'refunded', amount: 1000 },
      { status: 'canceled', amount: 1000 },
    ]);
    await expect(service.summary(WS)).resolves.toMatchObject({ paidTotal: 150, openTotal: 30 });
  });

  it('saves a valid charge and writes who did it', async () => {
    const { service, repo, audit } = setup();
    await service.create(WS, valid, ADMIN);
    expect(repo.create).toHaveBeenCalledWith(WS, valid);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'billing.record_created', actorId: ADMIN, workspaceId: WS }),
    );
  });

  it.each([
    ['no description', { description: ' ' }],
    ['a zero amount', { amount: 0 }],
    ['a fraction of an agora', { amount: 10.5 }],
    ['an amount sent as text', { amount: '9900' }],
    ['a date that does not exist', { chargedOn: '2026-02-30' }],
    ['an unknown status', { status: 'done' }],
    ['a script link', { documentUrl: 'javascript:alert(1)' }],
    ['a document number without a type', { documentType: null, documentUrl: null }],
  ])('refuses %s', async (_name, change) => {
    const { service, repo } = setup();
    await expect(service.create(WS, { ...valid, ...change }, ADMIN)).rejects.toThrow(InvalidBillingRecordError);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('reports a charge that is not in the workspace and logs nothing', async () => {
    const { service, audit } = setup([], false);
    await expect(service.update(WS, 'x', valid, ADMIN)).rejects.toThrow(BillingRecordNotFoundError);
    await expect(service.remove(WS, 'x', ADMIN)).rejects.toThrow(BillingRecordNotFoundError);
    expect(audit.record).not.toHaveBeenCalled();
  });
});
