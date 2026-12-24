import { PLATFORM_WORKSPACE_SLUG, UserId, WorkspaceId } from '@kodem/contracts';
import {
  AdminRepository,
  MemberRepository,
  WorkspaceRepository,
} from '@kodem/database';
import { ProviderAccessService } from '@kodem/platform/connections';
import { MemberService } from './member.service';

const WORKSPACE = 'ws_1' as WorkspaceId;
const USER = 'usr_1' as UserId;

describe('MemberService.deleteWorkspace', () => {
  let remove: jest.SpyInstance;
  let capture: jest.SpyInstance;
  let release: jest.SpyInstance;
  const access = [{ marker: 'captured' }];

  function setup(role: string | null, slug = 'acme') {
    jest
      .spyOn(MemberRepository.prototype, 'findByUserAndWorkspace')
      .mockResolvedValue((role ? { role } : null) as never);
    jest
      .spyOn(WorkspaceRepository.prototype, 'findById')
      .mockResolvedValue({ id: WORKSPACE, slug } as never);
    remove = jest
      .spyOn(AdminRepository.prototype, 'deleteWorkspace')
      .mockResolvedValue(undefined);
    capture = jest
      .spyOn(ProviderAccessService.prototype, 'captureWorkspace')
      .mockResolvedValue(access as never);
    release = jest
      .spyOn(ProviderAccessService.prototype, 'release')
      .mockResolvedValue(undefined);
    return new MemberService();
  }

  afterEach(() => jest.restoreAllMocks());

  it('lets the owner delete the workspace', async () => {
    await setup('owner').deleteWorkspace(WORKSPACE, USER);
    expect(remove).toHaveBeenCalledWith(WORKSPACE);
  });

  it('reads provider access before the delete and releases it after', async () => {
    await setup('owner').deleteWorkspace(WORKSPACE, USER);
    expect(release).toHaveBeenCalledWith(access);
    const [read] = capture.mock.invocationCallOrder;
    const [removed] = remove.mock.invocationCallOrder;
    const [released] = release.mock.invocationCallOrder;
    expect(read).toBeLessThan(removed);
    expect(removed).toBeLessThan(released);
  });

  it('keeps the providers connected when the delete fails', async () => {
    const service = setup('owner');
    remove.mockRejectedValue(new Error('db'));
    await expect(service.deleteWorkspace(WORKSPACE, USER)).rejects.toThrow('db');
    expect(release).not.toHaveBeenCalled();
  });

  it.each(['admin', 'member', 'viewer', null])(
    'refuses a user whose membership role is %s',
    async (role) => {
      await expect(
        setup(role).deleteWorkspace(WORKSPACE, USER),
      ).rejects.toThrow('רק הבעלים');
      expect(remove).not.toHaveBeenCalled();
    },
  );

  it('refuses to delete the platform workspace', async () => {
    await expect(
      setup('owner', PLATFORM_WORKSPACE_SLUG).deleteWorkspace(WORKSPACE, USER),
    ).rejects.toThrow('סביבת המערכת');
    expect(remove).not.toHaveBeenCalled();
  });
});
