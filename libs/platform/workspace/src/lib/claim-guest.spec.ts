import type { UserId, WorkspaceId } from '@kodem/contracts';
import { MemberRepository, PrismaEventStore, UserRepository, WorkspaceRepository } from '@kodem/database';
import { SubscriptionService } from '@kodem/platform/subscription';
import { WorkspaceSetupService } from './workspace-setup.service';

const WS = 'ws_1' as WorkspaceId;
const USER = 'usr_1' as UserId;

describe('WorkspaceSetupService.claimGuestWorkspace', () => {
  afterEach(() => jest.restoreAllMocks());

  it('tells the rest of the system, once the workspace is no longer a guest one', async () => {
    const setupData = { guest: true, guestClaimSecret: 'secret', businessApproved: true };
    jest.spyOn(WorkspaceRepository.prototype, 'findById').mockResolvedValue({ id: WS, ownerId: USER, onboardingStep: 2, setupData } as never);
    const update = jest.spyOn(WorkspaceRepository.prototype, 'updateOnboarding').mockResolvedValue({} as never);
    jest.spyOn(MemberRepository.prototype, 'findByUserAndWorkspace').mockResolvedValue({ role: 'owner' } as never);
    jest.spyOn(UserRepository.prototype, 'setActiveWorkspace').mockResolvedValue(undefined as never);
    const subscribe = jest.spyOn(SubscriptionService.prototype, 'ensureForWorkspace').mockResolvedValue({} as never);
    const save = jest.spyOn(PrismaEventStore.prototype, 'save').mockResolvedValue(undefined as never);

    await new WorkspaceSetupService().claimGuestWorkspace(USER, { workspaceId: WS, claimSecret: 'secret' });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ type: 'workspace.updated', workspaceId: WS, payload: { claimed: true } }));
    expect(save.mock.invocationCallOrder[0]).toBeGreaterThan(update.mock.invocationCallOrder[0]);
    expect(save.mock.invocationCallOrder[0]).toBeGreaterThan(subscribe.mock.invocationCallOrder[0]);
  });
});
